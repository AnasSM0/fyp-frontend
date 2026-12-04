"""HirdUp Python harness: python python_harness.py /src/solution.py

Reads {"function", "signature", "tests": [{"index", "name", "args": [...]}]} from
/src/tests.json and prints one line per test on the real stdout:

    @@RESULT@@ {"index": ..., "name": ..., "ok": true, "value": ..., "stdout": ...}
    @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}

or, when the solution does not load (syntax error, error at import, function
missing), a single line
``@@COMPILE_ERROR@@ {"error": ...}``. "ok" means the call returned; pass or fail
is decided on the server. The candidate's own output is captured per test and
truncated, so it can never push result lines out of the capped stream.
"""
import io
import json
import os
import sys
import traceback

RESULT = "@@RESULT@@ "
COMPILE_ERROR = "@@COMPILE_ERROR@@ "
STDOUT_BUDGET = 16 * 1024  # candidate output kept across the whole run
VALUE_LIMIT = 16 * 1024  # serialised return value per test
TRUNCATED = "\n... [output truncated]\n"

_out_fd = os.dup(1)  # results go here even if the candidate closes stdout
_parent_pid = os.getpid()


def _emit(prefix, payload, encoded_value=None):
    """Write one marker line. ``encoded_value`` is spliced in as "value" without
    re-parsing it, so a deep but serialisable return value cannot crash the harness."""
    line = json.dumps(payload, default=_jsonable)
    if encoded_value is not None:
        line = line[:-1] + ', "value": ' + encoded_value + "}"
    data = (prefix + line + "\n").encode("utf-8", "replace")
    while data:
        data = data[os.write(_out_fd, data):]


def _jsonable(value):
    if isinstance(value, (set, frozenset)):
        return list(value)
    raise TypeError(f"return value of type {type(value).__name__} is not JSON-serialisable")


class _Capture(io.TextIOBase):
    """Collects candidate output against a run-wide budget."""

    budget = STDOUT_BUDGET

    def __init__(self):
        self.parts = []
        self.truncated = False

    def writable(self):
        return True

    def write(self, text):
        if not isinstance(text, str):
            text = str(text)
        room = _Capture.budget
        if len(text) > room:
            if room:
                self.parts.append(text[:room])
            _Capture.budget = 0
            self.truncated = True
        else:
            self.parts.append(text)
            _Capture.budget -= len(text)
        return len(text)

    def text(self):
        return "".join(self.parts) + (TRUNCATED if self.truncated else "")


def _captured(fn):
    capture = _Capture()
    saved = sys.stdout, sys.stderr
    sys.stdout = sys.stderr = capture
    try:
        return fn(), None, capture.text()
    except BaseException as exc:  # SystemExit and KeyboardInterrupt fail the test too
        return None, exc, capture.text()
    finally:
        sys.stdout, sys.stderr = saved
        if os.getpid() != _parent_pid:  # a fork of the candidate's: never report twice
            os._exit(0)


def _describe(exc):
    return "".join(traceback.format_exception_only(type(exc), exc)).strip()


def main():
    with open("/src/tests.json", encoding="utf-8") as handle:
        job = json.load(handle)
    with open(sys.argv[1], encoding="utf-8") as handle:
        source = handle.read()

    try:
        compiled = compile(source, "solution.py", "exec")
    except (SyntaxError, ValueError) as exc:
        _emit(COMPILE_ERROR, {"error": _describe(exc)})
        return

    # Code that does not load (or lacks the function) fails like a compile error:
    # every test fails, including tests that expect an error.
    namespace = {"__name__": "solution", "__builtins__": __builtins__}
    _, load_error, load_stdout = _captured(lambda: exec(compiled, namespace))
    entry = namespace.get(job["function"])
    if load_error is not None:
        _emit(COMPILE_ERROR, {"error": f"{_describe(load_error)} (while loading your code)"})
        return
    if not callable(entry):
        _emit(COMPILE_ERROR, {"error": f"function {job['function']} is not defined"})
        return

    for index, test in enumerate(job["tests"]):
        stdout = load_stdout if index == 0 else ""
        value, error, call_stdout = _captured(lambda: entry(*test["args"]))
        stdout += call_stdout
        if error is not None:
            _emit(RESULT, {"index": test["index"], "name": test["name"], "ok": False, "error": _describe(error), "stdout": stdout})
            continue
        try:
            encoded = json.dumps(value, default=_jsonable)
        except (TypeError, ValueError) as exc:
            _emit(RESULT, {"index": test["index"], "name": test["name"], "ok": False, "error": str(exc), "stdout": stdout})
            continue
        if len(encoded) > VALUE_LIMIT:
            _emit(RESULT, {"index": test["index"], "name": test["name"], "ok": False,
                           "error": f"return value is too large (over {VALUE_LIMIT // 1024} KB)", "stdout": stdout})
            continue
        _emit(RESULT, {"index": test["index"], "name": test["name"], "ok": True, "stdout": stdout}, encoded)


if __name__ == "__main__":
    main()
