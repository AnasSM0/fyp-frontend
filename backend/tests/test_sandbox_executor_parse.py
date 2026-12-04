"""Reading harness output without Docker: every stdout line is untrusted, because
candidate code can write straight to fd 1 (os.write, fs.writeSync)."""
import json

import pytest

from app.services.sandbox import docker_runner, executor
from app.services.sandbox.docker_runner import ContainerResult
from app.services.sandbox.executor import _parse_output, run_tests
from app.services.sandbox.spec import parse_execution_spec

SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "add",
        "signature": {
            "params": [{"name": "a", "type": "int"}, {"name": "b", "type": "int"}],
            "returns": "int",
        },
        "languages": ["python"],
        "examples": [
            {"name": "small", "args": {"a": 1, "b": 2}, "expected": 3},
            {"name": "negative", "args": {"a": -4, "b": 1}, "expected": -3},
        ],
    }
)

DEEP = "[" * 5000 + "]" * 5000


def _line(**payload) -> str:
    return "@@RESULT@@ " + json.dumps(payload)


HOSTILE_LINES = [
    "@@RESULT@@ " + json.dumps({"index": 0, "name": "small", "ok": True, "value": 0})[:-1] + ', "x": ' + DEEP + "}",
    "@@RESULT@@ " + DEEP,
    '@@RESULT@@ {"index": [], "name": [], "ok": true, "value": 3}',
    '@@RESULT@@ {"index": {"a": 1}, "ok": true, "value": 3}',
    '@@RESULT@@ {"index": true, "ok": true, "value": 3}',
    '@@RESULT@@ {"index": 99, "ok": true, "value": 3}',
    '@@RESULT@@ {"index": -1, "ok": true, "value": 3}',
    '@@RESULT@@ {"index": 1.0, "ok": true, "value": 3}',
    '@@RESULT@@ ["not", "a", "dict"]',
    "@@RESULT@@ not json at all",
    "@@RESULT@@ " + "9" * 5000,
    "@@COMPILE_ERROR@@ " + DEEP,
    "@@COMPILE_ERROR@@ [1, 2]",
]


@pytest.mark.parametrize("line", HOSTILE_LINES, ids=range(len(HOSTILE_LINES)))
def test_hostile_line_is_ignored_not_raised(line):
    results, compile_error, stray = _parse_output(line + "\n", 2)
    assert results == {}
    assert compile_error is None
    assert stray == [line]


def test_results_are_keyed_by_index_and_last_wins():
    stdout = "\n".join(
        [
            _line(index=0, name="small", ok=True, value=1),
            "candidate junk",
            _line(index=1, name="small", ok=True, value=-3),
            _line(index=0, name="small", ok=True, value=3),
        ]
    )
    results, compile_error, stray = _parse_output(stdout, 2)
    assert results[0]["value"] == 3
    assert results[1]["value"] == -3
    assert compile_error is None
    assert stray == ["candidate junk"]


def test_compile_error_line_is_read():
    results, compile_error, _ = _parse_output('@@COMPILE_ERROR@@ {"error": "SyntaxError: bad"}\n', 2)
    assert results == {}
    assert compile_error == "SyntaxError: bad"


def _fake_run(stdout: str, exit_code: int = 0):
    def run_container(language, files, command, *, timeout_s):
        return ContainerResult(exit_code=exit_code, stdout=stdout, stderr="", timed_out=False, duration_ms=5)

    return run_container


@pytest.mark.parametrize("line", HOSTILE_LINES, ids=range(len(HOSTILE_LINES)))
def test_run_tests_survives_hostile_output(monkeypatch, line):
    good = "\n".join(
        [_line(index=0, name="small", ok=True, value=3), _line(index=1, name="negative", ok=True, value=-3)]
    )
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(line + "\n" + good))
    result = run_tests(SPEC, "python", "def add(a, b):\n    return a + b\n", SPEC.examples)
    assert result.status == "passed", result
    assert line[:200] in result.stdout


def test_deep_value_fails_the_test_without_crashing(monkeypatch):
    # A value that parses but is too deep to compare or print must fail its test, not the run.
    deep = json.loads("[" * 900 + "]" * 900)
    stdout = "\n".join(
        [
            "@@RESULT@@ " + json.dumps({"index": 0, "name": "small", "ok": True, "value": deep}),
            _line(index=1, name="negative", ok=True, value=-3),
        ]
    )
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(stdout))
    monkeypatch.setattr(executor, "values_equal", _raise(RecursionError))
    result = run_tests(SPEC, "python", "x", SPEC.examples)
    assert result.status == "failed", result
    assert result.test_results[0].passed is False


def _raise(exc_type):
    def boom(*args, **kwargs):
        raise exc_type("boom")

    return boom


def test_unreadable_output_becomes_error_status(monkeypatch):
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(_line(index=0, name="small", ok=True, value=3)))
    monkeypatch.setattr(executor, "_judge", _raise(RuntimeError))
    result = run_tests(SPEC, "python", "x", SPEC.examples)
    assert result.status == "error"
    assert result.passed_count == 0


def test_duplicate_test_names_are_judged_separately(monkeypatch):
    # Callers may pass examples and hidden tests together; results are matched by position.
    tests = [
        {"name": "same", "args": {"a": 1, "b": 2}, "expected": 3},
        {"name": "same", "args": {"a": 5, "b": 5}, "expected": 10},
    ]
    stdout = "\n".join(
        [_line(index=0, name="same", ok=True, value=3), _line(index=1, name="same", ok=True, value=10)]
    )
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(stdout))
    result = run_tests(SPEC, "python", "x", tests)
    assert result.status == "passed", result
    assert [t.passed for t in result.test_results] == [True, True]


def test_tests_json_carries_index_name_and_args_only(monkeypatch):
    seen = {}

    def run_container(language, files, command, *, timeout_s):
        seen.update(json.loads(files["tests.json"]))
        return ContainerResult(0, "", "", False, 5)

    monkeypatch.setattr(docker_runner, "run_container", run_container)
    run_tests(SPEC, "python", "x", SPEC.examples)
    assert seen["tests"] == [
        {"index": 0, "name": "small", "args": [1, 2]},
        {"index": 1, "name": "negative", "args": [-4, 1]},
    ]


@pytest.mark.parametrize("args", ["1, 2", 3, None])
def test_malformed_args_give_a_clean_error(monkeypatch, args):
    monkeypatch.setattr(docker_runner, "run_container", _raise(AssertionError))
    result = run_tests(SPEC, "python", "x", [{"name": "bad", "args": args, "expected": 3}])
    assert result.status == "error"
    assert "args" in result.message
