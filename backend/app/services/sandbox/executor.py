"""Run a candidate's code against tests in the sandbox and judge the results.

The container only ever sees each test's index, name and arguments (for a class
test, each step's call and arguments, or ``advance``): expected values, ``raises``
flags, checkers and reference code stay on the server, where results are compared
with ``values_equal`` or the test's checker.

tests.json (``container_payload``)::

    {"kind": "function", "function", "signature", "tests": [{"index", "name", "args"}]}
    {"kind": "class", "class_name", "void_methods", "tests": [{"index", "name",
        "steps": [{"call", "args"} | {"advance": seconds}]}]}

Harness result lines on the real stdout::

    @@RESULT@@ {"index", "name", "ok": true, "value", "stdout"}
    @@RESULT@@ {"index", "name", "ok": false, "error", "stdout"}
    @@COMPILE_ERROR@@ {"error"}

For a class test, "value" is a list with one entry per step (null for the
constructor and ``advance`` steps). A test whose step k raised has "ok": false,
"step": k and the k values before it, which are still compared.

Java and C++ need typed arguments: ``adapters`` generates the source that decodes
them and calls the candidate's code.
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Literal

from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services.sandbox import docker_runner
from app.services.sandbox import compare, sql_runner
from app.services.sandbox.adapters import generate_call_adapter, generate_class_adapter
from app.services.sandbox.compare import values_equal
from app.services.sandbox.docker_runner import ContainerResult, RunnerBusy, RunnerOffline
from app.services.sandbox.spec import ExecutionSpec, Language

__all__ = ["container_payload", "generate_call_adapter", "generate_class_adapter", "run_tests"]

logger = logging.getLogger(__name__)

HARNESS_DIR = Path(__file__).resolve().parents[3] / "sandbox" / "harness"
RUN_TIMEOUT_S = 5.0
COMPILE_TIMEOUT_S = 10.0  # java and cpp only, before the run's own budget
COMPILED = ("java", "cpp")
RESULT_MARK = "@@RESULT@@ "
COMPILE_ERROR_MARK = "@@COMPILE_ERROR@@ "
JS_ENTRY = "__hirdupEntry"
_IDENTIFIER = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")


def _job(language: Language, spec: ExecutionSpec, code: str, tests_json: str) -> tuple[dict[str, str], list[str]]:
    """Files for ``/src`` and the command that runs them."""
    name = spec.class_name if spec.kind == "class" else spec.function_name
    if language == "python":
        files = {
            "harness.py": (HARNESS_DIR / "python_harness.py").read_text(encoding="utf-8"),
            "solution.py": code,
            "tests.json": tests_json,
        }
        return files, ["python", "-I", "-B", "-u", "/src/harness.py", "/src/solution.py"]
    if language in ("javascript", "typescript"):
        solution = "solution.mjs" if language == "javascript" else "solution.mts"
        entry = f'\n;globalThis.{JS_ENTRY} = typeof {name} === "function" ? {name} : undefined;\n'
        files = {
            "harness.mjs": (HARNESS_DIR / "js_harness.mjs").read_text(encoding="utf-8"),
            solution: code + entry,
            "tests.json": tests_json,
        }
        # transform (not strip-only) so TypeScript-only syntax such as parameter properties
        # (`constructor(private size: number)`) and enums runs too.
        flags = ["--experimental-transform-types"] if language == "typescript" else []
        return files, ["node", *flags, "--disable-warning=ExperimentalWarning", "/src/harness.mjs", f"/src/{solution}"]
    if language == "java":
        # A class question's code is <ClassName>.java, so `public class LRUCache` compiles.
        files = {
            f"{name}.java" if spec.kind == "class" else "Solution.java": code,
            "HirdupCall.java": _adapter("java", spec),
            "tests.json": tests_json,
        }
        # harness.jar and the JVM flags are baked into the image (images/java/Dockerfile).
        run = f"exec java $HIRDUP_JAVA_FLAGS -cp /opt/hirdup/harness.jar Harness /work/src /work/classes {COMPILE_TIMEOUT_S:g} {RUN_TIMEOUT_S:g}"
        return files, ["sh", "-c", run]
    if language == "cpp":
        files = {
            "main.cpp": _adapter("cpp", spec),
            "solution.cpp": code,
            "tests.json": tests_json,
        }
        return files, ["sh", "-c", _CPP_SCRIPT]
    raise ValueError(f"no harness for {language}")


def _adapter(language: Literal["java", "cpp"], spec: ExecutionSpec) -> str:
    if spec.kind == "class":
        return generate_class_adapter(language, spec.class_name or "", spec.methods)
    return generate_call_adapter(language, spec.signature or {}, spec.function_name or "")


# harness.o, the precompiled header and the flags they were built with are baked into
# the image (images/cpp/Dockerfile). Compiler output is escaped into one
# @@COMPILE_ERROR@@ line by hirdup-report, never printed raw.
_CPP_SCRIPT = (
    "cd /work/src && "
    f"timeout -k 1 {COMPILE_TIMEOUT_S:g} g++ $HIRDUP_CXXFLAGS -w -fmax-errors=10 -fdiagnostics-color=never "
    "-I/opt/hirdup -o /work/prog main.cpp /opt/hirdup/harness.o > /work/compile.txt 2>&1; "
    "status=$?; "
    "if [ $status -ne 0 ]; then "
    f"if [ $status -ge 124 ]; then echo 'Compilation stopped: it took longer than {COMPILE_TIMEOUT_S:g} s.' >> /work/compile.txt; fi; "
    "exec /opt/hirdup/hirdup-report /work/compile.txt; "
    "fi; "
    "started=$(date +%s%N); "
    f"timeout -k 1 {RUN_TIMEOUT_S:g} /work/prog /src/tests.json; "
    "status=$?; "
    # A program that ignores SIGTERM gets timeout's KILL: 137, like the memory cap's
    # kill. Only the run budget tells them apart; report a timeout as 124.
    f'if [ $status -eq 137 ] && [ $(( ($(date +%s%N) - started) / 1000000 )) -ge {int(RUN_TIMEOUT_S * 1000)} ]; then exit 124; fi; '
    "exit $status"
)


def _time_limit(language: Language) -> float:
    """The container's wall clock: compiled languages get the compile budget on top."""
    return COMPILE_TIMEOUT_S + RUN_TIMEOUT_S + 1 if language in COMPILED else RUN_TIMEOUT_S


def _positional(params: list[dict[str, Any]], args: Any, where: str) -> list[Any]:
    if isinstance(args, list):
        return args
    if not isinstance(args, dict):
        raise ValueError(f"{where}: args must be a list or an object")
    return [args.get(param["name"]) for param in params]


def _positional_args(spec: ExecutionSpec, test: dict[str, Any]) -> list[Any]:
    params = (spec.signature or {}).get("params", [])
    return _positional(params, test.get("args", []), f"test {test.get('name')!r}")


def _named_args(spec: ExecutionSpec, test: dict[str, Any]) -> dict[str, Any]:
    """A function test's arguments by parameter name (what checkers read)."""
    args = test.get("args", [])
    if isinstance(args, dict):
        return dict(args)
    params = (spec.signature or {}).get("params", [])
    return {param["name"]: value for param, value in zip(params, args)}


def _container_steps(spec: ExecutionSpec, test: dict[str, Any]) -> list[dict[str, Any]]:
    steps = test.get("steps")
    if not isinstance(steps, list) or not steps:
        raise ValueError(f"test {test.get('name')!r}: a class test needs steps")
    out: list[dict[str, Any]] = []
    for k, step in enumerate(steps):
        if not isinstance(step, dict):
            raise ValueError(f"test {test.get('name')!r}: step {k} must be an object")
        if "advance" in step:
            out.append({"advance": step["advance"]})
            continue
        call = step.get("call")
        params = spec.methods.get(call, {}).get("params", []) if isinstance(call, str) else []
        out.append({"call": call, "args": _positional(params, step.get("args", []), f"test {test.get('name')!r}, step {k}")})
    return out


def container_payload(spec: ExecutionSpec, tests: list[dict]) -> dict[str, Any]:
    """tests.json: only what the harness needs to make the calls, never an expected value."""
    if spec.kind == "class":
        return {
            "kind": "class",
            "class_name": spec.class_name,
            # signature information, not an expected value: their results are not encoded
            "void_methods": sorted(
                name for name, method in spec.methods.items()
                if name != "constructor" and str(method.get("returns", "")).strip() == "void"
            ),
            "tests": [
                {"index": index, "name": str(t.get("name", "")), "steps": _container_steps(spec, t)}
                for index, t in enumerate(tests)
            ],
        }
    return {
        "kind": "function",
        "function": spec.function_name,
        "signature": spec.signature,
        "tests": [
            {"index": index, "name": str(t.get("name", "")), "args": _positional_args(spec, t)}
            for index, t in enumerate(tests)
        ],
    }


def _parse_output(stdout: str, count: int) -> tuple[dict[int, dict], str | None, list[str]]:
    """Result lines by test index (last wins), a compile error, and the other lines.

    Every line is untrusted (candidate code can write to fd 1 directly), so a line
    that is malformed, too deeply nested to parse, or names no known test index is
    kept as plain output and never raises.
    """
    results: dict[int, dict] = {}
    compile_error: str | None = None
    stray: list[str] = []
    for line in stdout.splitlines():
        mark = next((m for m in (RESULT_MARK, COMPILE_ERROR_MARK) if line.startswith(m)), None)
        payload = None
        if mark:
            try:
                payload = json.loads(line[len(mark):])
            except Exception:  # ValueError, RecursionError on deep nesting, ...
                payload = None
        index = payload.get("index") if isinstance(payload, dict) else None
        if mark == RESULT_MARK and type(index) is int and 0 <= index < count:
            results[index] = payload
        elif mark == COMPILE_ERROR_MARK and isinstance(payload, dict) and isinstance(payload.get("error"), str):
            compile_error = payload["error"]
        elif line.strip():
            stray.append(line)
    return results, compile_error, stray


def _dump(value: Any) -> str:
    try:
        return json.dumps(value)
    except Exception:  # not JSON, or too deep to serialise
        return "<value could not be displayed>"


def _text(value: Any) -> str:
    return value if isinstance(value, str) else _dump(value)


def _compare(actual: Any, expected: Any, unordered: bool) -> tuple[bool, str | None]:
    try:
        return values_equal(actual, expected, unordered=unordered), None
    except Exception as exc:  # a comparison that blows up fails this test, never the run
        return False, f"could not compare the result: {type(exc).__name__}"


def _judge(spec: ExecutionSpec, test: dict[str, Any], result: dict | None, missing_reason: str) -> CodeTestResult:
    if spec.kind == "class":
        return _judge_steps(spec, test, result, missing_reason)
    name = str(test.get("name", ""))
    check = test.get("check")
    if check:
        expected = f"any answer accepted by {check}" if "expected" not in test else _dump(test.get("expected"))
    else:
        expected = None if test.get("raises") else _dump(test.get("expected"))
    if result is None:
        return CodeTestResult(name=name, passed=False, expected_output=expected, error=missing_reason)
    if test.get("raises"):
        if result.get("ok"):
            return CodeTestResult(name=name, passed=False, expected_output="an error",
                                  actual_output=_dump(result.get("value")), error="expected an error, but the call returned")
        return CodeTestResult(name=name, passed=True, expected_output="an error", error=_text(result.get("error")))
    if not result.get("ok"):
        return CodeTestResult(name=name, passed=False, expected_output=expected, error=_text(result.get("error")))
    actual = result.get("value")
    if check:
        try:
            passed, error = compare.CHECKERS[check](_named_args(spec, test), actual) is True, None
        except Exception as exc:  # a checker that blows up on odd output fails this test
            passed, error = False, f"could not check the result: {type(exc).__name__}"
    else:
        passed, error = _compare(actual, test.get("expected"), bool(test.get("unordered")))
    return CodeTestResult(name=name, passed=passed, expected_output=expected, actual_output=_dump(actual), error=error)


def _step_label(k: int, step: dict[str, Any]) -> str:
    if "advance" in step:
        return f"step {k} (advance {step['advance']} s)"
    return f"step {k} ({step.get('call')})"


def _judge_steps(spec: ExecutionSpec, test: dict[str, Any], result: dict | None, missing_reason: str) -> CodeTestResult:
    """A class test passes when it ran every step and each step with an ``expected``
    matched. The result's step values are untrusted: anything but a list of the
    right length fails the test."""
    name = str(test.get("name", ""))
    steps = test.get("steps") or []
    expected = _dump([step.get("expected") for step in steps])
    if result is None:
        return CodeTestResult(name=name, passed=False, expected_output=expected, error=missing_reason)
    values = result.get("value")
    completed = result.get("ok") is True
    if not isinstance(values, list) or len(values) > len(steps) or (completed and len(values) != len(steps)):
        error = _text(result.get("error")) if not completed and result.get("error") is not None else None
        return CodeTestResult(name=name, passed=False, expected_output=expected,
                              error=error or "the step results could not be read")
    for k, (step, actual) in enumerate(zip(steps, values)):
        if "expected" not in step:
            continue
        ok, compare_error = _compare(actual, step["expected"], bool(step.get("unordered")))
        if not ok:
            return CodeTestResult(name=name, passed=False, expected_output=_dump(step["expected"]),
                                  actual_output=_dump(actual),
                                  error=f"{_step_label(k, step)}: {compare_error or 'wrong result'}")
    if not completed:
        error = result.get("error")
        return CodeTestResult(name=name, passed=False, expected_output=expected, actual_output=_dump(values),
                              error=_text(error) if error is not None else f"stopped after step {len(values) - 1}")
    return CodeTestResult(name=name, passed=True, expected_output=expected, actual_output=_dump(values))


def _response(status: str, tests: list[dict], results: list[CodeTestResult], message: str, *,
              stdout: str = "", stderr: str = "", runtime_ms: int = 0) -> RunCodeResponse:
    passed = sum(1 for r in results if r.passed)
    return RunCodeResponse(
        status=status, passed_count=passed, failed_count=len(tests) - passed, total_count=len(tests),
        runtime_ms=runtime_ms, memory_mb=None, test_results=results,
        stdout=stdout[: docker_runner.OUTPUT_CAP], stderr=stderr[: docker_runner.OUTPUT_CAP], message=message,
    )


def _not_run(status: str, tests: list[dict], message: str) -> RunCodeResponse:
    results = [CodeTestResult(name=str(t.get("name", "")), passed=False, error=message) for t in tests]
    return _response(status, tests, results, message)


def run_tests(spec: ExecutionSpec, language: Language, code: str, tests: list[dict]) -> RunCodeResponse:
    """Run ``code`` in ``language`` against ``tests`` (examples or hidden) and judge each test."""
    if spec.kind not in ("function", "class", "sql"):
        return _not_run("error", tests, f"{spec.kind} questions are not supported by this runner yet")
    if language not in spec.languages:
        return _not_run("error", tests, f"{language} is not offered for this question")
    if spec.kind == "sql":
        try:
            return sql_runner.run_sql_tests(spec, code, tests)
        except Exception:  # a surprise is an error result, never a crash, but it is logged
            logger.exception("SQL run failed unexpectedly")
            return _not_run("error", tests, "The query could not be run")
    entry = spec.class_name if spec.kind == "class" else spec.function_name
    if not _IDENTIFIER.fullmatch(entry or ""):
        return _not_run("error", tests, f"bad {spec.kind} name {entry!r}")
    try:
        files, command = _job(language, spec, code, json.dumps(container_payload(spec, tests)))
    except ValueError as exc:
        return _not_run("error", tests, str(exc))

    try:
        run: ContainerResult = docker_runner.run_container(language, files, command, timeout_s=_time_limit(language))
    except RunnerBusy:
        return _not_run("busy", tests, "The code runner is busy. Try again in a moment.")
    except RunnerOffline as exc:
        return _not_run("offline", tests, f"Code runner offline: {exc}")

    try:
        return _judge_run(spec, tests, run)
    except Exception:  # the output is candidate-controlled: a surprise is an error result, never a crash
        response = _not_run("error", tests, "The run's output could not be read")
        response.runtime_ms = run.duration_ms
        return response


def _judge_run(spec: ExecutionSpec, tests: list[dict], run: ContainerResult) -> RunCodeResponse:
    """Match the harness's result lines to ``tests`` by position and judge each one."""
    results, compile_error, stray = _parse_output(run.stdout, len(tests))
    if compile_error is not None:
        judged = [CodeTestResult(name=str(t.get("name", "")), passed=False, error=compile_error) for t in tests]
        return _response("compile_error", tests, judged, f"Your code could not be loaded:\n{compile_error}",
                         stderr=run.stderr, runtime_ms=run.duration_ms)

    if run.timed_out:
        missing = f"Timed out: the tests did not finish within {RUN_TIMEOUT_S:g} s"
    elif run.exit_code == 137:
        missing = "Stopped: the run used more than 256 MB of memory"
    elif run.exit_code == 0:
        missing = "No result: this test's output could not be read"
    else:
        missing = f"No result: the run stopped early (exit code {run.exit_code})"
    judged = [_judge(spec, t, results.get(index), missing) for index, t in enumerate(tests)]

    stdout = "".join(_text(results[i].get("stdout") or "") for i in sorted(results))
    if stray:  # output that bypassed the harness's capture (e.g. os.write to fd 1)
        stdout += "\n".join(stray) + "\n"
    passed = sum(1 for r in judged if r.passed)
    if run.timed_out:
        status, message = "timeout", missing
    elif len(results) < len(tests):
        status, message = "error", missing
    elif passed == len(tests):
        status, message = "passed", f"All {len(tests)} tests passed"
    else:
        status, message = "failed", f"{passed} of {len(tests)} tests passed"
    return _response(status, tests, judged, message, stdout=stdout, stderr=run.stderr, runtime_ms=run.duration_ms)
