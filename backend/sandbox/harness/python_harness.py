"""HirdUp Python harness: python python_harness.py /src/solution.py

Reads {"kind": "function", "function", "signature", "tests": [{"index", "name",
"args": [...]}]} or {"kind": "class", "class_name", "tests": [{"index", "name",
"steps": [{"call", "args"} | {"advance": seconds}]}]} from /src/tests.json and
prints one line per test on the real stdout:

    @@RESULT@@ {"index": ..., "name": ..., "ok": true, "value": ..., "stdout": ...}
    @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}

A class test's value is a list with one entry per step (None for the constructor
and advance steps); when step k raises, the line has "ok": false, "step": k and
the k values before it.

The solution sees two globals: ``clock``, a fake clock that restarts at 0 for each
test (``now()`` in seconds, ``sleep(seconds)``, ``set_timeout(fn, ms)`` returning
an id, ``clear_timeout(id)``; time only moves through sleep and advance steps,
which run due timers in order), and ``CallbackFailure``, what a scripted
``{"$callback": "fails_then"}`` argument raises while it is failing.

or, when the solution does not load (syntax error, error at import, function
missing), a single line
``@@COMPILE_ERROR@@ {"error": ...}``. "ok" means the call returned; pass or fail
is decided on the server. The candidate's own output is captured per test and
truncated, so it can never push result lines out of the capped stream.
"""
import copy
import heapq
import io
import json
import math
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


MAX_DELAY_US = 10**15  # about 31 years of virtual time


def _micros(amount, per_unit):
    """A delay in whole microseconds (``per_unit`` us per unit), clamped to
    [0, MAX_DELAY_US]: virtual time is an integer, so sums of delays never drift."""
    if isinstance(amount, bool) or not isinstance(amount, (int, float)):
        raise TypeError(f"expected a number, got {type(amount).__name__}")
    us = float(amount) * per_unit
    if math.isnan(us) or us <= 0:
        return 0
    return MAX_DELAY_US if us >= MAX_DELAY_US else math.floor(us + 0.5)


class FakeClock:
    """Virtual time for timer questions: tests are deterministic and instant."""

    def __init__(self):
        self.reset()

    def reset(self):
        self._now = 0
        self._timers = []  # heap of (due, id, fn)
        self._cancelled = set()
        self._next_id = 1

    def now(self):
        return self._now / 1e6

    def set_timeout(self, fn, ms=0):
        if not callable(fn):
            raise TypeError("set_timeout needs a function")
        timer_id = self._next_id
        self._next_id += 1
        heapq.heappush(self._timers, (self._now + _micros(ms, 1e3), timer_id, fn))
        return timer_id

    def clear_timeout(self, timer_id):
        self._cancelled.add(timer_id)

    def sleep(self, seconds):
        self.advance(seconds)

    def advance(self, seconds):
        """Move time forward, running each due timer at its own time (ties: first set, first run)."""
        target = self._now + _micros(seconds, 1e6)
        while self._timers and self._timers[0][0] <= target:
            due, timer_id, fn = heapq.heappop(self._timers)
            if timer_id in self._cancelled:
                self._cancelled.discard(timer_id)
                continue
            self._now = max(self._now, due)
            fn()
        self._now = max(self._now, target)


class CallbackFailure(Exception):
    """Raised by a scripted callback on the calls it is set to fail."""


def _fails_then(spec):
    fail_times, returns = spec["fail_times"], spec["returns"]
    calls = [0]

    def callback(*_args, **_kwargs):
        calls[0] += 1
        if calls[0] <= fail_times:
            raise CallbackFailure(f"callback failed on call {calls[0]} (it fails its first {fail_times} calls)")
        return copy.deepcopy(returns)

    return callback


def _build_args(args):
    """Scripted callbacks in the arguments become functions."""
    return [_fails_then(a) if isinstance(a, dict) and a.get("$callback") == "fails_then" else a for a in args]


clock = FakeClock()


def _encode(value):
    """(encoded JSON, None) or (None, error message)."""
    try:
        encoded = json.dumps(value, default=_jsonable)
    except (TypeError, ValueError, RecursionError) as exc:
        return None, str(exc) or type(exc).__name__
    if len(encoded) > VALUE_LIMIT:
        return None, f"return value is too large (over {VALUE_LIMIT // 1024} KB)"
    return encoded, None


def _run_function(entry, test):
    clock.reset()
    value, error, stdout = _captured(lambda: entry(*_build_args(test["args"])))
    if error is not None:
        return {"ok": False, "error": _describe(error)}, None, stdout
    encoded, problem = _encode(value)
    if problem:
        return {"ok": False, "error": problem}, None, stdout
    return {"ok": True}, encoded, stdout


def _run_steps(cls, test, void_methods):
    """Every step in order on one fresh instance; stops at the first step that raises.
    A void method's return value is never encoded (None, as in Java and C++)."""
    clock.reset()
    state = {"instance": None}
    encoded = []
    size = 2
    stdout = ""
    for k, step in enumerate(test["steps"]):
        if "advance" in step:
            label = f"step {k} (advance {step['advance']} s)"
            run = lambda: clock.advance(step["advance"])  # noqa: E731
        elif step["call"] == "constructor":
            label = f"step {k} (constructor)"
            run = lambda: state.__setitem__("instance", cls(*_build_args(step["args"])))  # noqa: E731
        else:
            label = f"step {k} ({step['call']})"

            def run(step=step):
                method = getattr(state["instance"], step["call"], None)
                if not callable(method):
                    raise AttributeError(f"{cls.__name__} has no method {step['call']}")
                return method(*_build_args(step["args"]))

        value, error, out = _captured(run)
        stdout += out
        if error is None and ("advance" in step or step.get("call") == "constructor" or step.get("call") in void_methods):
            value = None
        piece, problem = (None, None) if error is not None else _encode(value)
        if error is not None or problem:
            message = f"{label}: {_describe(error) if error is not None else problem}"
            return {"ok": False, "error": message, "step": k}, "[" + ",".join(encoded) + "]", stdout
        size += len(piece) + 1
        if size > VALUE_LIMIT:
            message = f"{label}: the step results are too large (over {VALUE_LIMIT // 1024} KB in all)"
            return {"ok": False, "error": message, "step": k}, "[" + ",".join(encoded) + "]", stdout
        encoded.append(piece)
    return {"ok": True}, "[" + ",".join(encoded) + "]", stdout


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
    namespace = {"__name__": "solution", "__builtins__": __builtins__, "clock": clock, "CallbackFailure": CallbackFailure}
    _, load_error, load_stdout = _captured(lambda: exec(compiled, namespace))
    is_class = job.get("kind") == "class"
    wanted = job["class_name"] if is_class else job["function"]
    entry = namespace.get(wanted)
    if load_error is not None:
        _emit(COMPILE_ERROR, {"error": f"{_describe(load_error)} (while loading your code)"})
        return
    if is_class and not isinstance(entry, type):
        _emit(COMPILE_ERROR, {"error": f"class {wanted} is not defined"})
        return
    if not callable(entry):
        _emit(COMPILE_ERROR, {"error": f"function {wanted} is not defined"})
        return

    for index, test in enumerate(job["tests"]):
        void_methods = set(job.get("void_methods") or [])
        outcome, encoded, stdout = _run_steps(entry, test, void_methods) if is_class else _run_function(entry, test)
        if index == 0:
            stdout = load_stdout + stdout
        _emit(RESULT, {"index": test["index"], "name": test["name"], **outcome, "stdout": stdout}, encoded)


if __name__ == "__main__":
    main()
