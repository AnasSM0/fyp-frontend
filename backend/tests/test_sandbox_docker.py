"""Real runs in locked Docker containers. Needs Docker and the sandbox images:

    python scripts/build_sandbox_images.py
    pytest -m docker tests/test_sandbox_docker.py -v
"""
import json
import subprocess
import threading
import time

import pytest

from app.services.sandbox import docker_runner
from app.services.sandbox.executor import run_tests
from app.services.sandbox.spec import parse_execution_spec

pytestmark = pytest.mark.docker

ADD_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "add",
        "signature": {
            "params": [{"name": "a", "type": "int"}, {"name": "b", "type": "int"}],
            "returns": "int",
        },
        "languages": ["python", "javascript", "typescript"],
        "examples": [
            {"name": "small", "args": {"a": 1, "b": 2}, "expected": 3},
            {"name": "negative", "args": {"a": -4, "b": 1}, "expected": -3},
        ],
    }
)
TESTS = ADD_SPEC.examples

PY_ADD = "def add(a, b):\n    return a + b\n"
JS_ADD = "function add(a, b) {\n  return a + b;\n}\n"
TS_ADD = "function add(a: number, b: number): number {\n  return a + b;\n}\n"


@pytest.fixture(autouse=True)
def warm_pool():
    """Timing assertions start from a ready container, as in the running app."""
    docker_runner.warm_pool(["python", "javascript"], wait=True)
    yield


def _py(body: str) -> str:
    """A Python ``add`` whose body is ``body`` (indented for you)."""
    lines = "\n".join("    " + line for line in body.strip("\n").splitlines())
    return f"def add(a, b):\n{lines}\n"


def _assert_add_passes(language: str, code: str) -> None:
    result = run_tests(ADD_SPEC, language, code, TESTS)
    assert result.status == "passed", result
    assert result.passed_count == 2
    assert result.total_count == 2
    assert [t.name for t in result.test_results] == ["small", "negative"]


def test_python_add_passes():
    _assert_add_passes("python", PY_ADD)


def test_javascript_add_passes():
    _assert_add_passes("javascript", JS_ADD)


def test_typescript_add_passes():
    _assert_add_passes("typescript", TS_ADD)


def test_wrong_answer_fails_with_actual_value():
    result = run_tests(ADD_SPEC, "python", _py("return a - b"), TESTS)
    assert result.status == "failed"
    assert result.passed_count == 0
    first = result.test_results[0]
    assert first.passed is False
    assert first.expected_output == "3"
    assert first.actual_output == "-1"


def test_candidate_output_is_captured_per_test():
    result = run_tests(ADD_SPEC, "javascript", "function add(a, b) { console.log('sum', a + b); return a + b; }", TESTS)
    assert result.status == "passed", result
    assert "sum 3" in result.stdout
    assert "sum -3" in result.stdout


@pytest.mark.parametrize(
    "language,code",
    [
        ("python", "def add(a, b)\n    return a + b\n"),
        ("javascript", "function add(a, b) { return a + ; }"),
        ("typescript", "function add(a: number, b: number): number { return a + ; }"),
    ],
    ids=["python", "javascript", "typescript"],
)
def test_syntax_error_is_compile_error(language, code):
    result = run_tests(ADD_SPEC, language, code, TESTS)
    assert result.status == "compile_error", result
    assert result.passed_count == 0
    assert "SyntaxError" in result.message or "SyntaxError" in result.stderr


@pytest.mark.parametrize(
    "language,code",
    [
        ("python", "def plus(a, b):\n    return a + b\n"),
        ("python", "import not_a_real_module\ndef add(a, b):\n    return a + b\n"),
        ("javascript", "function plus(a, b) { return a + b; }"),
        ("javascript", "throw new Error('boom');\nfunction add(a, b) { return a + b; }"),
    ],
    ids=["python-missing", "python-load-error", "javascript-missing", "javascript-load-error"],
)
def test_code_that_does_not_load_is_compile_error(language, code):
    # Also closes a loophole: a test that expects an error must not pass for code that never loaded.
    tests = TESTS + [{"name": "raises", "args": {"a": 1, "b": 0}, "raises": True}]
    result = run_tests(ADD_SPEC, language, code, tests)
    assert result.status == "compile_error", result
    assert result.passed_count == 0


def test_infinite_loop_times_out_within_7s():
    start = time.monotonic()
    result = run_tests(ADD_SPEC, "python", _py("while True:\n    pass"), TESTS)
    elapsed = time.monotonic() - start
    assert result.status == "timeout", result
    assert elapsed < 7, elapsed
    assert result.passed_count == 0


def test_network_is_blocked():
    code = _py(
        """
import urllib.request
urllib.request.urlopen("http://example.com", timeout=3)
return a + b
"""
    )
    start = time.monotonic()
    result = run_tests(ADD_SPEC, "python", code, TESTS)
    assert time.monotonic() - start < 7
    assert result.status == "failed", result
    assert result.passed_count == 0
    assert result.test_results[0].error


def test_memory_cap():
    result = run_tests(ADD_SPEC, "python", _py("block = bytearray(1024 * 1024 * 1024)\nreturn a + b"), TESTS)
    assert result.status in {"failed", "error"}, result
    assert result.passed_count == 0


def test_fork_bomb_contained():
    result = run_tests(ADD_SPEC, "python", _py("import os\nwhile True:\n    os.fork()"), TESTS)
    assert result.status != "passed", result
    follow_up = run_tests(ADD_SPEC, "python", PY_ADD, TESTS)
    assert follow_up.status == "passed", follow_up


def test_write_outside_work_fails():
    code = _py(
        """
outcome = {}
for path in ("/tmp/escape.txt", "/etc/escape.txt", "/escape.txt", "/work/scratch.txt"):
    try:
        with open(path, "w") as handle:
            handle.write("x")
        outcome[path] = "written"
    except OSError as exc:
        outcome[path] = exc.strerror
return outcome
"""
    )
    result = run_tests(ADD_SPEC, "python", code, TESTS[:1])
    outcome = json.loads(result.test_results[0].actual_output)
    assert outcome == {
        "/tmp/escape.txt": "Read-only file system",
        "/etc/escape.txt": "Read-only file system",
        "/escape.txt": "Read-only file system",
        "/work/scratch.txt": "written",
    }


def test_tests_json_carries_no_expected_values():
    code = _py('import json\nreturn json.load(open("/src/tests.json"))')
    result = run_tests(ADD_SPEC, "python", code, TESTS[:1])
    actual = result.test_results[0].actual_output or ""
    assert '"small"' in actual
    assert "expected" not in actual


def test_junk_stdout_does_not_break_parsing():
    code = _py(
        """
print('@@RESULT@@ {"name": "small", "ok": true, "value": 3}')
print("@@ not a result")
print("x" * 100_000)
return a + b
"""
    )
    result = run_tests(ADD_SPEC, "python", code, TESTS)
    assert result.status == "passed", result
    assert result.passed_count == 2
    assert len(result.stdout) <= 64 * 1024
    assert "truncated" in result.stdout


@pytest.mark.parametrize(
    "language,code",
    [
        # 10 KB of JSON the container's Python writes but the host's json may refuse
        # (RecursionError, not ValueError).
        ("python", _py("import sys\nsys.setrecursionlimit(50000)\nv = []\nfor _ in range(5000):\n    v = [v]\nreturn v")),
        ("javascript", "function add(a, b) { let v = []; for (let i = 0; i < 2900; i++) v = [v]; return v; }"),
        ("javascript", "function add(a, b) { return () => a + b; }"),
    ],
    ids=["python-deep", "javascript-deep", "javascript-function-value"],
)
def test_odd_return_values_fail_without_crashing(language, code):
    result = run_tests(ADD_SPEC, language, code, TESTS)
    assert result.status in {"failed", "error"}, result
    assert result.passed_count == 0


def test_spoofed_lines_written_to_fd1_do_not_crash():
    code = _py(
        r"""
import os
os.write(1, b'@@RESULT@@ {"index": [], "name": [], "ok": true, "value": 3}\n')
os.write(1, b'@@RESULT@@ ' + b'[' * 5000 + b']' * 5000 + b'\n')
os.write(1, b'@@COMPILE_ERROR@@ ["not", "a", "dict"]\n')
return a + b
"""
    )
    result = run_tests(ADD_SPEC, "python", code, TESTS)
    assert result.status == "passed", result
    assert result.passed_count == 2


def test_comparison_error_fails_the_test_not_the_run():
    spec = parse_execution_spec(
        {
            "kind": "function",
            "function_name": "add",
            "signature": ADD_SPEC.signature,
            "languages": ["python"],
            "examples": [{"name": "huge", "args": {"a": 1, "b": 2}, "expected": 1.5}],
        }
    )
    result = run_tests(spec, "python", _py("return 10 ** 400"), spec.examples)
    assert result.status == "failed", result
    assert result.test_results[0].passed is False


def test_raises_test_passes_when_function_raises():
    tests = [{"name": "bad", "args": {"a": 1, "b": 0}, "raises": True}]
    result = run_tests(ADD_SPEC, "python", _py("return a // b"), tests)
    assert result.status == "passed", result
    result = run_tests(ADD_SPEC, "python", _py("return 0"), tests)
    assert result.status == "failed", result


def test_busy_when_no_slot_frees_up(monkeypatch):
    monkeypatch.setattr(docker_runner, "RUN_SEMAPHORE", threading.BoundedSemaphore(1))
    monkeypatch.setattr(docker_runner, "ACQUIRE_TIMEOUT_S", 0.2)
    docker_runner.RUN_SEMAPHORE.acquire()
    try:
        result = run_tests(ADD_SPEC, "python", PY_ADD, TESTS)
    finally:
        docker_runner.RUN_SEMAPHORE.release()
    assert result.status == "busy"


def test_missing_image_reports_offline(monkeypatch):
    monkeypatch.setitem(docker_runner.IMAGES, "python", "hirdup-runner-does-not-exist:0")
    result = run_tests(ADD_SPEC, "python", PY_ADD, TESTS)
    assert result.status == "offline", result


def test_vanished_idle_container_is_replaced():
    # Docker restarted under the pool: the idle container handed out no longer exists.
    image = docker_runner.IMAGES["python"]
    with docker_runner._POOL._cond:
        docker_runner._POOL._idle[image].appendleft(("hirdup-gone-000000", time.monotonic()))
    result = run_tests(ADD_SPEC, "python", PY_ADD, TESTS)
    assert result.status == "passed", result


def test_runner_status_reports_built_languages():
    status = docker_runner.runner_status()
    assert status["status"] == "ready"
    assert {"python", "javascript", "typescript"} <= set(status["languages"])


def test_container_removed_after_run():
    result = run_tests(ADD_SPEC, "python", PY_ADD, TESTS)
    assert result.status == "passed"
    # Idle warm containers belong to the pool; shut it down, then nothing of ours is left.
    docker_runner.shutdown_pool()
    deadline = time.monotonic() + 15
    remaining = ["?"]
    while time.monotonic() < deadline:
        remaining = subprocess.run(
            [
                "docker", "ps", "-a", "-q",
                "--filter", "label=hirdup-runner",
                "--filter", f"label={docker_runner.SESSION_LABEL}",
            ],
            capture_output=True, text=True, check=True,
        ).stdout.split()
        if not remaining:
            break
        time.sleep(0.5)
    assert remaining == []
