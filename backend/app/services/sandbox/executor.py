"""Run a candidate's code against tests in the sandbox and judge the results.

The container only ever sees each test's index, name and arguments: expected values,
``raises`` flags and reference code stay on the server, where results are
compared with ``values_equal``.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services.sandbox import docker_runner
from app.services.sandbox.compare import values_equal
from app.services.sandbox.docker_runner import ContainerResult, RunnerBusy, RunnerOffline
from app.services.sandbox.spec import ExecutionSpec, Language

HARNESS_DIR = Path(__file__).resolve().parents[3] / "sandbox" / "harness"
RUN_TIMEOUT_S = 5.0
RESULT_MARK = "@@RESULT@@ "
COMPILE_ERROR_MARK = "@@COMPILE_ERROR@@ "
JS_ENTRY = "__hirdupEntry"
_IDENTIFIER = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")


def _job(language: Language, spec: ExecutionSpec, code: str, tests_json: str) -> tuple[dict[str, str], list[str]]:
    """Files for ``/src`` and the command that runs them."""
    name = spec.function_name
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
        flags = ["--experimental-strip-types"] if language == "typescript" else []
        return files, ["node", *flags, "--disable-warning=ExperimentalWarning", "/src/harness.mjs", f"/src/{solution}"]
    raise ValueError(f"no harness for {language}")


def _positional_args(spec: ExecutionSpec, test: dict[str, Any]) -> list[Any]:
    args = test.get("args", [])
    if isinstance(args, list):
        return args
    if not isinstance(args, dict):
        raise ValueError(f"test {test.get('name')!r}: args must be a list or an object")
    params = (spec.signature or {}).get("params", [])
    return [args.get(param["name"]) for param in params]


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


def _judge(test: dict[str, Any], result: dict | None, missing_reason: str) -> CodeTestResult:
    name = str(test.get("name", ""))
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
    try:
        passed = values_equal(actual, test.get("expected"), unordered=bool(test.get("unordered")))
        error = None
    except Exception as exc:  # a comparison that blows up fails this test, never the run
        passed, error = False, f"could not compare the result: {type(exc).__name__}"
    return CodeTestResult(name=name, passed=passed, expected_output=expected, actual_output=_dump(actual), error=error)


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
    if spec.kind != "function":
        return _not_run("error", tests, f"{spec.kind} questions are not supported by this runner yet")
    if language not in spec.languages:
        return _not_run("error", tests, f"{language} is not offered for this question")
    if not _IDENTIFIER.fullmatch(spec.function_name or ""):
        return _not_run("error", tests, f"bad function name {spec.function_name!r}")
    try:
        payload = {
            "function": spec.function_name,
            "signature": spec.signature,
            "tests": [
                {"index": index, "name": str(t.get("name", "")), "args": _positional_args(spec, t)}
                for index, t in enumerate(tests)
            ],
        }
        files, command = _job(language, spec, code, json.dumps(payload))
    except ValueError as exc:
        return _not_run("error", tests, str(exc))

    try:
        run: ContainerResult = docker_runner.run_container(language, files, command, timeout_s=RUN_TIMEOUT_S)
    except RunnerBusy:
        return _not_run("busy", tests, "The code runner is busy. Try again in a moment.")
    except RunnerOffline as exc:
        return _not_run("offline", tests, f"Code runner offline: {exc}")

    try:
        return _judge_run(tests, run)
    except Exception:  # the output is candidate-controlled: a surprise is an error result, never a crash
        response = _not_run("error", tests, "The run's output could not be read")
        response.runtime_ms = run.duration_ms
        return response


def _judge_run(tests: list[dict], run: ContainerResult) -> RunCodeResponse:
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
    judged = [_judge(t, results.get(index), missing) for index, t in enumerate(tests)]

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
