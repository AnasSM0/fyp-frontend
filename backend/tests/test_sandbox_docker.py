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
    docker_runner.warm_pool(["python", "javascript", "java", "cpp"], wait=True)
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
    assert {"python", "javascript", "typescript", "java", "cpp"} <= set(status["languages"])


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


# ---- Java and C++ ------------------------------------------------------------------

COMPILED_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "add",
        "signature": ADD_SPEC.signature,
        "languages": ["java", "cpp"],
        "examples": ADD_SPEC.examples,
    }
)

JAVA_ADD = "class Solution {\n    public long add(long a, long b) {\n        return a + b;\n    }\n}\n"
CPP_ADD = "long add(long a, long b) {\n    return a + b;\n}\n"


def _java(body: str, *, returns: str = "long", params: str = "long a, long b", imports: str = "") -> str:
    """A Java ``Solution`` whose ``add`` method has ``body``."""
    return f"{imports}\nclass Solution {{\n    public {returns} add({params}) {{\n{body}\n    }}\n}}\n"


def _cpp(body: str, *, returns: str = "long", params: str = "long a, long b") -> str:
    return f"#include <bits/stdc++.h>\nusing namespace std;\n{returns} add({params}) {{\n{body}\n}}\n"


def test_java_add_passes():
    result = run_tests(COMPILED_SPEC, "java", JAVA_ADD, TESTS)
    assert result.status == "passed", result
    assert result.passed_count == 2
    assert [t.name for t in result.test_results] == ["small", "negative"]


def test_cpp_add_passes():
    result = run_tests(COMPILED_SPEC, "cpp", CPP_ADD, TESTS)
    assert result.status == "passed", result
    assert result.passed_count == 2
    assert [t.name for t in result.test_results] == ["small", "negative"]


def test_java_static_method_passes():
    code = "public class Solution {\n    public static long add(long a, long b) { return a + b; }\n}\n"
    result = run_tests(COMPILED_SPEC, "java", code, TESTS)
    assert result.status == "passed", result


@pytest.mark.parametrize("language", ["java", "cpp"])
def test_int64_arguments_round_trip(language):
    # Grammar ``int`` is 64-bit in every language: 2**53 + 1 is not even a double.
    tests = [
        {"name": "beyond double", "args": {"a": 2**53 + 1, "b": 0}, "expected": 2**53 + 1},
        {"name": "beyond int32", "args": {"a": 2**40, "b": -(2**62)}, "expected": 2**40 - 2**62},
        {"name": "not an int", "args": {"a": 1e20, "b": 0}, "expected": 0},
    ]
    result = run_tests(COMPILED_SPEC, language, JAVA_ADD if language == "java" else CPP_ADD, tests)
    assert [t.passed for t in result.test_results] == [True, True, False], result
    assert result.test_results[0].actual_output == str(2**53 + 1)
    assert "bad test input" in result.test_results[2].error


TALLY_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "tally",
        "signature": {"params": [{"name": "nums", "type": "list<int>"}], "returns": "map<string,int>"},
        "languages": ["java", "cpp"],
        "examples": [
            {"name": "mixed", "args": {"nums": [1, 2, 3, 4, 5]}, "expected": {"even": 2, "odd": 3}},
            {"name": "empty", "args": {"nums": []}, "expected": {"even": 0, "odd": 0}},
        ],
    }
)


def test_java_list_and_map_types():
    code = """import java.util.*;

class Solution {
    public Map<String, Long> tally(List<Long> nums) {
        Map<String, Long> counts = new HashMap<>();
        counts.put("even", 0L);
        counts.put("odd", 0L);
        for (long n : nums) counts.merge(n % 2 == 0 ? "even" : "odd", 1L, Long::sum);
        return counts;
    }
}
"""
    result = run_tests(TALLY_SPEC, "java", code, TALLY_SPEC.examples)
    assert result.status == "passed", result
    assert json.loads(result.test_results[0].actual_output) == {"even": 2, "odd": 3}


def test_cpp_list_and_map_types():
    code = """#include <bits/stdc++.h>
using namespace std;
map<string, long> tally(const vector<long>& nums) {
    map<string, long> counts{{"even", 0}, {"odd", 0}};
    for (long n : nums) counts[n % 2 == 0 ? "even" : "odd"]++;
    return counts;
}
"""
    result = run_tests(TALLY_SPEC, "cpp", code, TALLY_SPEC.examples)
    assert result.status == "passed", result


SUMMARY_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "summarize",
        "signature": {
            "params": [{"name": "nums", "type": "list<int>"}, {"name": "limit", "type": "int?"}],
            "returns": "object{items:list<int>,total:int}",
        },
        "languages": ["java", "cpp"],
        "examples": [
            {"name": "sorted", "args": {"nums": [3, 1, 2], "limit": None}, "expected": {"items": [1, 2, 3], "total": 6}},
            {"name": "limited", "args": {"nums": [3, 1, 2], "limit": 2}, "expected": {"items": [1, 2], "total": 3}},
        ],
    }
)


def test_cpp_object_return():
    code = """#include <bits/stdc++.h>
using namespace std;
Result summarize(vector<long> nums, optional<long> limit) {
    sort(nums.begin(), nums.end());
    if (limit && (size_t)*limit < nums.size()) nums.resize(*limit);
    long total = accumulate(nums.begin(), nums.end(), 0L);
    return Result{nums, total};
}
"""
    result = run_tests(SUMMARY_SPEC, "cpp", code, SUMMARY_SPEC.examples)
    assert result.status == "passed", result
    assert json.loads(result.test_results[0].actual_output) == {"items": [1, 2, 3], "total": 6}


def test_java_object_return():
    code = """import java.util.*;

class Solution {
    Result summarize(List<Long> nums, Optional<Long> limit) {
        List<Long> items = new ArrayList<>(nums);
        Collections.sort(items);
        if (limit.isPresent() && limit.get() < items.size()) items = items.subList(0, (int) (long) limit.get());
        long total = 0;
        for (long n : items) total += n;
        return new Result(items, total);
    }
}
"""
    result = run_tests(SUMMARY_SPEC, "java", code, SUMMARY_SPEC.examples)
    assert result.status == "passed", result


def test_java_compile_error():
    result = run_tests(COMPILED_SPEC, "java", _java("        return a + ;"), TESTS)
    assert result.status == "compile_error", result
    assert result.passed_count == 0
    assert "Solution.java" in result.message
    assert "/work" not in result.message


def test_cpp_compile_error():
    result = run_tests(COMPILED_SPEC, "cpp", _cpp("    return a + ;"), TESTS)
    assert result.status == "compile_error", result
    assert result.passed_count == 0
    assert "solution.cpp" in result.message


@pytest.mark.parametrize(
    "language,code",
    [
        ("java", "class Solution {\n    public int plus(int a, int b) { return a + b; }\n}\n"),
        ("java", "class Solution {\n    static { if (true) throw new RuntimeException(\"boom\"); }\n"
                 "    public long add(long a, long b) { return a + b; }\n}\n"),
        ("cpp", "long plus(long a, long b) { return a + b; }\n"),
    ],
    ids=["java-missing", "java-load-error", "cpp-missing"],
)
def test_compiled_code_that_does_not_load_is_compile_error(language, code):
    tests = TESTS + [{"name": "raises", "args": {"a": 1, "b": 0}, "raises": True}]
    result = run_tests(COMPILED_SPEC, language, code, tests)
    assert result.status == "compile_error", result
    assert result.passed_count == 0


def test_compiled_output_is_captured_per_test():
    java = run_tests(COMPILED_SPEC, "java", _java('        System.out.println("sum " + (a + b));\n        return a + b;'), TESTS)
    cpp = run_tests(COMPILED_SPEC, "cpp", _cpp('    printf("sum %ld\\n", a + b);\n    cout << "via cout" << endl;\n    return a + b;'), TESTS)
    for result in (java, cpp):
        assert result.status == "passed", result
        assert "sum 3" in result.stdout and "sum -3" in result.stdout
    assert "via cout" in cpp.stdout


def test_compiled_huge_output_is_truncated():
    java = run_tests(COMPILED_SPEC, "java", _java('        for (int i = 0; i < 200000; i++) System.out.println("spam spam spam");\n        return a + b;'), TESTS)
    cpp = run_tests(COMPILED_SPEC, "cpp", _cpp('    for (int i = 0; i < 2000000; i++) puts("spam spam spam");\n    return a + b;'), TESTS)
    for result in (java, cpp):
        assert result.status == "passed", result
        assert len(result.stdout) <= 64 * 1024
        assert "truncated" in result.stdout


def test_java_infinite_loop_times_out():
    start = time.monotonic()
    result = run_tests(COMPILED_SPEC, "java", _java("        while (true) { }"), TESTS)
    elapsed = time.monotonic() - start
    assert result.status == "timeout", result
    assert result.passed_count == 0
    assert elapsed < 12, elapsed


def test_cpp_infinite_loop_times_out():
    start = time.monotonic()
    result = run_tests(COMPILED_SPEC, "cpp", _cpp("    volatile long x = 0;\n    while (true) x++;"), TESTS)
    assert result.status == "timeout", result
    assert time.monotonic() - start < 12


def test_cpp_program_ignoring_sigterm_is_a_timeout_not_memory():
    # timeout's KILL (exit 137) after the run budget must not read as the memory cap.
    code = _cpp("    signal(SIGTERM, SIG_IGN);\n    volatile long x = 0;\n    while (true) x++;")
    start = time.monotonic()
    result = run_tests(COMPILED_SPEC, "cpp", code, TESTS)
    assert result.status == "timeout", result
    assert "memory" not in result.message
    assert time.monotonic() - start < 12


def test_cpp_segfault_is_a_clear_error():
    # ``int* volatile`` keeps -O2 from proving the pointer null (and emitting a trap instead).
    code = _cpp("    if (a < 0) { int* volatile p = nullptr; return *p; }\n    return a + b;")
    result = run_tests(COMPILED_SPEC, "cpp", code, TESTS)
    # The crash handler reports the crashing (last) test, so every test has a result.
    assert result.status == "failed", result
    first, second = result.test_results
    assert first.passed is True
    assert second.passed is False
    assert "segmentation fault" in second.error.lower()


def test_cpp_exception_fails_only_that_test():
    code = _cpp('    if (a < 0) throw std::invalid_argument("negative");\n    return a + b;')
    result = run_tests(COMPILED_SPEC, "cpp", code, TESTS)
    assert result.status == "failed", result
    assert "negative" in result.test_results[1].error


@pytest.mark.parametrize(
    "language,code",
    [
        ("java", _java("        return a < 0 ? deep(a, 0) : a + b;\n    }\n    long deep(long a, long n) {\n        return deep(a, n + 1) + 1;")),
        ("cpp", "long deep(long n) { volatile char pad[256]; pad[0] = 1; return deep(n + 1) + pad[0]; }\n"
                "long add(long a, long b) { return a < 0 ? deep(0) : a + b; }\n"),
    ],
    ids=["java", "cpp"],
)
def test_stack_overflow_fails_cleanly(language, code):
    result = run_tests(COMPILED_SPEC, language, code, TESTS)
    assert result.status in {"failed", "error"}, result
    assert result.test_results[0].passed is True
    assert result.test_results[1].passed is False


@pytest.mark.parametrize(
    "language,code",
    [
        ("java", _java("        long[][] hog = new long[1000][];\n        for (int i = 0; i < hog.length; i++) hog[i] = new long[1 << 20];\n        return hog.length;")),
        ("cpp", _cpp("    vector<vector<long>> hog;\n    for (int i = 0; i < 1000; i++) hog.emplace_back(1 << 20, 1);\n    return hog.size();")),
        ("java", _java("        while (true) new Thread(() -> { try { Thread.sleep(60000); } catch (InterruptedException e) { } }).start();")),
        ("cpp", _cpp("    while (true) fork();")),
    ],
    ids=["java-memory", "cpp-memory", "java-thread-bomb", "cpp-fork-bomb"],
)
def test_compiled_resource_abuse_is_contained(language, code):
    start = time.monotonic()
    result = run_tests(COMPILED_SPEC, language, code, TESTS)
    assert result.status in {"failed", "error", "timeout"}, result
    assert result.passed_count == 0
    assert time.monotonic() - start < 25
    follow_up = run_tests(COMPILED_SPEC, language, JAVA_ADD if language == "java" else CPP_ADD, TESTS)
    assert follow_up.status == "passed", follow_up


def test_compiled_values_round_trip_exactly():
    spec = parse_execution_spec(
        {
            "kind": "function",
            "function_name": "echo",
            "signature": {"params": [{"name": "big", "type": "int"}, {"name": "x", "type": "float"}], "returns": "list<float>"},
            "languages": ["java", "cpp"],
            "examples": [],
        }
    )
    tests = [{"name": "precise", "args": {"big": 1, "x": 0.1}, "expected": [9007199254740993, 0.30000000000000004, 0.1]}]
    java = "import java.util.*;\nclass Solution {\n    List<Object> echo(long big, double x) {\n" \
           "        return List.of(9007199254740993L, 0.1 + 0.2, x);\n    }\n}\n"
    cpp = "#include <bits/stdc++.h>\nstd::tuple<long, double, double> echo(long big, double x) {\n" \
          "    return {9007199254740993L, 0.1 + 0.2, x};\n}\n"
    for language, code in (("java", java), ("cpp", cpp)):
        result = run_tests(spec, language, code, tests)
        assert result.status == "passed", result
        assert result.test_results[0].actual_output == "[9007199254740993, 0.30000000000000004, 0.1]"


def test_compiled_odd_strings_round_trip():
    spec = parse_execution_spec(
        {
            "kind": "function",
            "function_name": "shout",
            "signature": {"params": [{"name": "s", "type": "string"}], "returns": "string"},
            "languages": ["java", "cpp"],
            "examples": [],
        }
    )
    text = 'quote " back \\ tab \t nl \n sep \u2028 emoji \U0001F600 é'
    tests = [{"name": "odd", "args": {"s": text}, "expected": text + "!"}]
    java = 'class Solution {\n    String shout(String s) { return s + "!"; }\n}\n'
    cpp = '#include <string>\nstd::string shout(const std::string& s) { return s + "!"; }\n'
    for language, code in (("java", java), ("cpp", cpp)):
        result = run_tests(spec, language, code, tests)
        assert result.status == "passed", result


def _assert_warm_run_under_4s(language: str, code: str) -> None:
    run_tests(COMPILED_SPEC, language, code, TESTS)  # warm-up: page cache, class-data archive
    # As in the app between a candidate's runs: the pool has a started container ready
    # (back-to-back runs faster than a cold start wait for one).
    docker_runner.warm_pool([language], wait=True)
    start = time.monotonic()
    result = run_tests(COMPILED_SPEC, language, code, TESTS)
    elapsed = time.monotonic() - start
    assert result.status == "passed", result
    assert elapsed < 4, elapsed


def test_java_runs_under_4s_warm():
    _assert_warm_run_under_4s("java", JAVA_ADD)


def test_cpp_runs_under_4s_warm():
    _assert_warm_run_under_4s("cpp", CPP_ADD)
