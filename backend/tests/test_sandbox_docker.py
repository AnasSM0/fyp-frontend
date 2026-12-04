"""Real runs in locked Docker containers. Needs Docker and the sandbox images:

    python scripts/build_sandbox_images.py
    pytest -m docker tests/test_sandbox_docker.py -v
"""
import json
import os
import subprocess
import threading
import time
import uuid

import pytest

from app.services.sandbox import docker_runner, sql_runner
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
def warm_pool(request):
    """Timing assertions start from a ready container, as in the running app.
    SQL runs use their own long-lived server, not the pool."""
    if not request.node.name.startswith("test_sql_"):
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


# ---- class tests, fake clock, callbacks and checkers (Task 4) ---------------------

LRU_SPEC = parse_execution_spec(
    {
        "kind": "class",
        "class_name": "LRUCache",
        "methods": {
            "constructor": {"params": [{"name": "capacity", "type": "int"}]},
            "get": {"params": [{"name": "key", "type": "int"}], "returns": "int"},
            "put": {"params": [{"name": "key", "type": "int"}, {"name": "value", "type": "int"}], "returns": "void"},
        },
        "languages": ["python", "javascript", "typescript", "java", "cpp"],
        "examples": [
            {
                "name": "evicts least recently used",
                "steps": [
                    {"call": "constructor", "args": [2]},
                    {"call": "put", "args": [1, 1]},
                    {"call": "put", "args": [2, 2]},
                    {"call": "get", "args": [1], "expected": 1},
                    {"call": "put", "args": [3, 3]},
                    {"call": "get", "args": [2], "expected": -1},
                    {"call": "put", "args": [4, 4]},
                    {"call": "get", "args": [1], "expected": -1},
                    {"call": "get", "args": {"key": 3}, "expected": 3},
                    {"call": "get", "args": [4], "expected": 4},
                ],
            },
            {
                "name": "update refreshes",
                "steps": [
                    {"call": "constructor", "args": {"capacity": 2}},
                    {"call": "put", "args": [1, 1]},
                    {"call": "put", "args": [2, 2]},
                    {"call": "put", "args": [1, 10]},
                    {"call": "put", "args": [3, 3]},
                    {"call": "get", "args": [1], "expected": 10},
                    {"call": "get", "args": [2], "expected": -1},
                ],
            },
        ],
        "hidden": [
            {
                "name": "fresh instance per test",
                "steps": [{"call": "constructor", "args": [1]}, {"call": "get", "args": [3], "expected": -1}],
            }
        ],
    }
)
LRU_TESTS = LRU_SPEC.examples + LRU_SPEC.hidden

LRU_CODE = {
    "python": """
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.items = OrderedDict()

    def get(self, key):
        if key not in self.items:
            return -1
        self.items.move_to_end(key)
        return self.items[key]

    def put(self, key, value):
        self.items[key] = value
        self.items.move_to_end(key)
        if len(self.items) > self.capacity:
            self.items.popitem(last=False)
""",
    "javascript": """
class LRUCache {
  constructor(capacity) {
    this.capacity = capacity;
    this.items = new Map();
  }
  get(key) {
    if (!this.items.has(key)) return -1;
    const value = this.items.get(key);
    this.items.delete(key);
    this.items.set(key, value);
    return value;
  }
  put(key, value) {
    this.items.delete(key);
    this.items.set(key, value);
    if (this.items.size > this.capacity) this.items.delete(this.items.keys().next().value);
  }
}
""",
    "typescript": """
class LRUCache {
  private items = new Map<number, number>();
  constructor(private capacity: number) {}
  get(key: number): number {
    if (!this.items.has(key)) return -1;
    const value = this.items.get(key)!;
    this.items.delete(key);
    this.items.set(key, value);
    return value;
  }
  put(key: number, value: number): void {
    this.items.delete(key);
    this.items.set(key, value);
    if (this.items.size > this.capacity) this.items.delete(this.items.keys().next().value!);
  }
}
""",
    "java": """
import java.util.*;

public class LRUCache {
    private final Map<Long, Long> items;

    public LRUCache(long capacity) {
        items = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Long, Long> eldest) {
                return size() > capacity;
            }
        };
    }

    public long get(long key) {
        return items.getOrDefault(key, -1L);
    }

    public void put(long key, long value) {
        items.put(key, value);
    }
}
""",
    "cpp": """
#include <bits/stdc++.h>
using namespace std;

class LRUCache {
    size_t capacity;
    list<pair<long, long>> order;
    unordered_map<long, list<pair<long, long>>::iterator> where;
public:
    explicit LRUCache(long capacity) : capacity(capacity) {}
    long get(long key) {
        auto it = where.find(key);
        if (it == where.end()) return -1;
        order.splice(order.begin(), order, it->second);
        return it->second->second;
    }
    void put(long key, long value) {
        auto it = where.find(key);
        if (it != where.end()) order.erase(it->second);
        order.push_front({key, value});
        where[key] = order.begin();
        if (order.size() > capacity) {
            where.erase(order.back().first);
            order.pop_back();
        }
    }
};
""",
}
LATENCY_TARGET_S = {"python": 2, "javascript": 2, "typescript": 2, "java": 4, "cpp": 4}


@pytest.mark.parametrize("language", list(LRU_CODE))
def test_lru_cache_class_all_languages(language):
    result = run_tests(LRU_SPEC, language, LRU_CODE[language], LRU_TESTS)  # also warms caches
    assert result.status == "passed", result
    assert result.passed_count == 3
    docker_runner.warm_pool([language], wait=True)
    start = time.monotonic()
    result = run_tests(LRU_SPEC, language, LRU_CODE[language], LRU_TESTS)
    elapsed = time.monotonic() - start
    assert result.status == "passed", result
    assert elapsed < LATENCY_TARGET_S[language], elapsed


def test_lru_wrong_answer_names_the_step():
    no_eviction = LRU_CODE["python"].replace("if len(self.items) > self.capacity:", "if False:")
    result = run_tests(LRU_SPEC, "python", no_eviction, LRU_TESTS)
    assert result.status == "failed", result
    first = result.test_results[0]
    assert not first.passed
    assert first.error.startswith("step 5 (get)")
    assert (first.expected_output, first.actual_output) == ("-1", "2")
    assert result.test_results[2].passed  # a fresh instance per test


@pytest.mark.parametrize(
    "language,code",
    [
        ("python", "class LRUCache:\n    def __init__(self, capacity):\n        self.items = {}\n"
                   "    def put(self, key, value):\n        self.items[key] = value\n"
                   "    def get(self, key):\n        return self.items[key]\n"),
        ("java", "import java.util.*;\npublic class LRUCache {\n    Map<Long, Long> items = new HashMap<>();\n"
                 "    public LRUCache(long capacity) {}\n    public void put(long key, long value) { items.put(key, value); }\n"
                 "    public long get(long key) { return items.get(key); }\n}\n"),
        ("cpp", "#include <bits/stdc++.h>\nstruct LRUCache {\n    std::map<long, long> items;\n"
                "    LRUCache(long) {}\n    void put(long key, long value) { items[key] = value; }\n"
                "    long get(long key) { return items.at(key); }\n};\n"),
    ],
    ids=["python", "java", "cpp"],
)
def test_exception_at_a_step_fails_with_the_step_named(language, code):
    result = run_tests(LRU_SPEC, language, code, LRU_TESTS)
    assert result.status == "failed", result
    first = result.test_results[0]
    assert not first.passed
    # Steps before the exception were compared: get(1) == 1 passed, so the error is the raise.
    assert first.error.startswith("step 5 (get)"), first.error


def test_class_tests_json_carries_no_expected_values():
    # get() answers 999, which no step expects, if tests.json carries any expected
    # value; it also prints the file so the assertion below sees what the container saw.
    code = LRU_CODE["python"] + (
        "\n    def get(self, key):\n"
        "        text = open('/src/tests.json').read()\n"
        "        print(text)\n"
        "        return 999 if 'expected' in text else self.items.get(key, -1)\n"
    )
    result = run_tests(LRU_SPEC, "python", code, LRU_SPEC.hidden)
    assert "fresh instance per test" in result.stdout, result  # the file was read
    assert "expected" not in result.stdout
    assert result.status == "passed", result


@pytest.mark.parametrize("language", ["python", "javascript", "typescript", "java", "cpp"])
def test_class_that_is_missing_is_a_compile_error(language):
    code = {"python": "class Other:\n    pass\n", "javascript": "class Other {}\n", "typescript": "class Other {}\n",
            "java": "class Other {}\n", "cpp": "struct Other {};\n"}[language]
    result = run_tests(LRU_SPEC, language, code, LRU_TESTS)
    assert result.status == "compile_error", result


DEBOUNCE_SPEC = parse_execution_spec(
    {
        "kind": "class",
        "class_name": "Debouncer",
        "methods": {
            "constructor": {"params": [{"name": "wait_ms", "type": "int"}]},
            "trigger": {"params": [{"name": "value", "type": "int"}], "returns": "void"},
            "fired": {"params": [], "returns": "list<int>"},
            "firedAt": {"params": [], "returns": "list<float>"},
        },
        "languages": ["python", "javascript", "typescript", "java", "cpp"],
        "examples": [
            {
                "name": "only the last trigger in a burst fires",
                "steps": [
                    {"call": "constructor", "args": [100]},
                    {"call": "trigger", "args": [1]},
                    {"advance": 0.05},
                    {"call": "trigger", "args": [2]},
                    {"advance": 0.099},
                    {"call": "fired", "args": [], "expected": []},
                    {"advance": 0.001},
                    {"call": "fired", "args": [], "expected": [2]},
                    {"call": "firedAt", "args": [], "expected": [0.15]},
                    {"call": "trigger", "args": [3]},
                    {"call": "trigger", "args": [4]},
                    {"advance": 1},
                    {"call": "fired", "args": [], "expected": [2, 4]},
                    {"call": "firedAt", "args": [], "expected": [0.15, 0.25]},
                ],
            },
            {
                "name": "clock restarts at zero",
                "steps": [
                    {"call": "constructor", "args": [10]},
                    {"call": "trigger", "args": [7]},
                    {"advance": 0.5},
                    {"call": "firedAt", "args": [], "expected": [0.01]},
                ],
            },
        ],
    }
)

DEBOUNCE_CODE = {
    "python": """
class Debouncer:
    def __init__(self, wait_ms):
        self.wait_ms = wait_ms
        self.timer = None
        self.log = []
        self.times = []

    def trigger(self, value):
        if self.timer is not None:
            clock.clear_timeout(self.timer)
        self.timer = clock.set_timeout(lambda: self._fire(value), self.wait_ms)

    def _fire(self, value):
        self.timer = None
        self.log.append(value)
        self.times.append(clock.now())

    def fired(self):
        return self.log

    def firedAt(self):
        return self.times
""",
    "javascript": """
class Debouncer {
  constructor(waitMs) { this.waitMs = waitMs; this.timer = null; this.log = []; this.times = []; }
  trigger(value) {
    if (this.timer !== null) clock.clearTimeout(this.timer);
    this.timer = clock.setTimeout(() => { this.timer = null; this.log.push(value); this.times.push(clock.now()); }, this.waitMs);
  }
  fired() { return this.log; }
  firedAt() { return this.times; }
}
""",
    "typescript": """
declare const clock: {
  now(): number;
  sleep(seconds: number): void;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
};

class Debouncer {
  private timer: number | null = null;
  private log: number[] = [];
  private times: number[] = [];
  constructor(private waitMs: number) {}
  trigger(value: number): void {
    if (this.timer !== null) clock.clearTimeout(this.timer);
    this.timer = clock.setTimeout(() => {
      this.timer = null;
      this.log.push(value);
      this.times.push(clock.now());
    }, this.waitMs);
  }
  fired(): number[] { return this.log; }
  firedAt(): number[] { return this.times; }
}
""",
    "java": """
import java.util.*;

public class Debouncer {
    private final long waitMs;
    private long timer = -1;
    private final List<Long> log = new ArrayList<>();
    private final List<Double> times = new ArrayList<>();

    public Debouncer(long waitMs) {
        this.waitMs = waitMs;
    }

    public void trigger(long value) {
        if (timer >= 0) {
            Clock.clearTimeout(timer);
        }
        timer = Clock.setTimeout(() -> {
            timer = -1;
            log.add(value);
            times.add(Clock.now());
        }, waitMs);
    }

    public List<Long> fired() {
        return log;
    }

    public List<Double> firedAt() {
        return times;
    }
}
""",
    "cpp": """
#include <bits/stdc++.h>

class Debouncer {
    long wait_ms;
    long timer = -1;
    std::vector<long> log;
    std::vector<double> times;
public:
    explicit Debouncer(long wait_ms) : wait_ms(wait_ms) {}
    void trigger(long value) {
        if (timer >= 0) Clock::clear_timeout(timer);
        timer = Clock::set_timeout([this, value] {
            timer = -1;
            log.push_back(value);
            times.push_back(Clock::now());
        }, wait_ms);
    }
    std::vector<long> fired() { return log; }
    std::vector<double> firedAt() { return times; }
};
""",
}


@pytest.mark.parametrize("language", list(DEBOUNCE_CODE))
def test_debounce_with_fake_clock(language):
    start = time.monotonic()
    result = run_tests(DEBOUNCE_SPEC, language, DEBOUNCE_CODE[language], DEBOUNCE_SPEC.examples)
    assert result.status == "passed", result
    assert time.monotonic() - start < 6  # virtual time: a 1 s advance takes no real time


def test_debounce_without_cancel_fails():
    eager = DEBOUNCE_CODE["python"].replace("clock.clear_timeout(self.timer)", "pass")
    result = run_tests(DEBOUNCE_SPEC, "python", eager, DEBOUNCE_SPEC.examples)
    assert result.status == "failed", result
    assert result.test_results[0].error.startswith("step 5 (fired)")  # 1 fired at 0.1 s


RETRY_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "retry",
        "signature": {
            "params": [
                {"name": "fn", "type": "callback<int>"},
                {"name": "attempts", "type": "int"},
                {"name": "delay_ms", "type": "int"},
            ],
            "returns": "object{value:int,at:float}",
        },
        "languages": ["python", "javascript", "typescript", "java", "cpp"],
        "examples": [
            {"name": "third try", "args": [{"$callback": "fails_then", "fail_times": 2, "returns": 7}, 3, 100],
             "expected": {"value": 7, "at": 0.3}},
            {"name": "first try", "args": [{"$callback": "fails_then", "fail_times": 0, "returns": 5}, 1, 100],
             "expected": {"value": 5, "at": 0}},
            {"name": "gives up", "args": [{"$callback": "fails_then", "fail_times": 3, "returns": 1}, 3, 10],
             "raises": True},
        ],
    }
)

RETRY_CODE = {
    "python": """
def retry(fn, attempts, delay_ms):
    for i in range(attempts):
        try:
            return {"value": fn(), "at": clock.now()}
        except Exception:
            if i + 1 == attempts:
                raise
            clock.sleep(delay_ms * 2 ** i / 1000)
""",
    "javascript": """
function retry(fn, attempts, delayMs) {
  for (let i = 0; ; i++) {
    try {
      return { value: fn(), at: clock.now() };
    } catch (error) {
      if (i + 1 >= attempts) throw error;
      clock.sleep((delayMs * 2 ** i) / 1000);
    }
  }
}
""",
    "typescript": """
function retry(fn: () => number, attempts: number, delayMs: number): { value: number; at: number } {
  for (let i = 0; ; i++) {
    try {
      return { value: fn(), at: clock.now() };
    } catch (error) {
      if (i + 1 >= attempts) throw error;
      clock.sleep((delayMs * 2 ** i) / 1000);
    }
  }
}
""",
    "java": """
import java.util.function.Supplier;

class Solution {
    public Result retry(Supplier<Long> fn, long attempts, long delayMs) {
        for (long i = 0; ; i++) {
            try {
                return new Result(fn.get(), Clock.now());
            } catch (RuntimeException error) {
                if (i + 1 >= attempts) {
                    throw error;
                }
                Clock.sleep(delayMs * (1L << i) / 1000.0);
            }
        }
    }
}
""",
    "cpp": """
#include <bits/stdc++.h>

Result retry(std::function<long()> fn, long attempts, long delay_ms) {
    for (long i = 0; ; i++) {
        try {
            long value = fn();
            return Result{value, Clock::now()};
        } catch (const std::exception&) {
            if (i + 1 >= attempts) throw;
            Clock::sleep(delay_ms * (1L << i) / 1000.0);
        }
    }
}
""",
}


@pytest.mark.parametrize("language", list(RETRY_CODE))
def test_retry_with_callback_fails_then_succeeds(language):
    result = run_tests(RETRY_SPEC, language, RETRY_CODE[language], RETRY_SPEC.examples)
    assert result.status == "passed", result
    assert result.passed_count == 3


@pytest.mark.parametrize(
    "language,code",
    [
        ("python", "def retry(fn, attempts, delay_ms):\n    return {'value': fn(), 'at': clock.now()}\n"),
        ("javascript", "function retry(fn, attempts, delayMs) { return { value: fn(), at: clock.now() }; }\n"),
        ("java", "import java.util.function.Supplier;\nclass Solution {\n"
                 "    Result retry(Supplier<Long> fn, long attempts, long delayMs) { return new Result(fn.get(), Clock.now()); }\n}\n"),
        ("cpp", "#include <functional>\nResult retry(std::function<long()> fn, long attempts, long delay_ms) {\n"
                "    return Result{fn(), Clock::now()};\n}\n"),
    ],
    ids=["python", "javascript", "java", "cpp"],
)
def test_a_failing_callback_is_recognisable(language, code):
    result = run_tests(RETRY_SPEC, language, code, RETRY_SPEC.examples)
    third_try, first_try, gives_up = result.test_results
    assert not third_try.passed
    assert "CallbackFailure" in third_try.error, third_try.error
    assert "call 1" in third_try.error, third_try.error
    assert first_try.passed and gives_up.passed


TWO_SUM_SPEC = parse_execution_spec(
    {
        "kind": "function",
        "function_name": "two_sum",
        "signature": {
            "params": [{"name": "nums", "type": "list<int>"}, {"name": "target", "type": "int"}],
            "returns": "list<int>",
        },
        "languages": ["python"],
        "examples": [
            {"name": "equal halves", "args": {"nums": [3, 3], "target": 6}, "check": "valid_two_sum"},
            {"name": "two valid pairs", "args": [[1, 5, 2, 4], 6], "check": "valid_two_sum"},
        ],
    }
)


@pytest.mark.parametrize(
    "code",
    [
        # hash map: [earlier, later]
        "def two_sum(nums, target):\n    seen = {}\n    for i, x in enumerate(nums):\n"
        "        if target - x in seen:\n            return [seen[target - x], i]\n        seen[x] = i\n",
        # hash map: [later, earlier]
        "def two_sum(nums, target):\n    seen = {}\n    for i, x in enumerate(nums):\n"
        "        if target - x in seen:\n            return [i, seen[target - x]]\n        seen[x] = i\n",
        # brute force from the end: picks the other valid pair
        "def two_sum(nums, target):\n    n = len(nums)\n    for i in reversed(range(n)):\n"
        "        for j in reversed(range(i)):\n            if nums[i] + nums[j] == target:\n                return (j, i)\n",
    ],
    ids=["earlier-later", "later-earlier", "other-pair"],
)
def test_two_sum_checker_accepts_either_order(code):
    result = run_tests(TWO_SUM_SPEC, "python", code, TWO_SUM_SPEC.examples)
    assert result.status == "passed", result


def test_two_sum_checker_rejects_a_wrong_pair():
    result = run_tests(TWO_SUM_SPEC, "python", "def two_sum(nums, target):\n    return [0, 0]\n", TWO_SUM_SPEC.examples)
    assert result.status == "failed", result
    assert result.passed_count == 0


def test_java_exception_with_a_broken_message_fails_only_its_test():
    code = (
        "class Solution {\n"
        "    static class Bad extends RuntimeException {\n"
        "        @Override public String toString() { throw new IllegalStateException(); }\n"
        "    }\n"
        "    public long add(long a, long b) {\n"
        "        if (a < 0) throw new Bad();\n"
        "        return a + b;\n"
        "    }\n"
        "}\n"
    )
    result = run_tests(COMPILED_SPEC, "java", code, TESTS)
    assert [t.passed for t in result.test_results] == [True, False], result
    assert "could not be read" in result.test_results[1].error


@pytest.mark.parametrize(
    "language,code",
    [
        # fluent put: `return self` is not JSON, but a void method's result is never encoded
        ("python", LRU_CODE["python"].replace("            self.items.popitem(last=False)\n",
                                              "            self.items.popitem(last=False)\n        return self\n")),
        # a circular `this`, as a linked-list LRU might return
        ("javascript", LRU_CODE["javascript"].replace(
            "if (this.items.size > this.capacity) this.items.delete(this.items.keys().next().value);",
            "if (this.items.size > this.capacity) this.items.delete(this.items.keys().next().value);\n"
            "    this.self = this;\n    return this;")),
    ],
    ids=["python-returns-self", "javascript-returns-circular-this"],
)
def test_void_method_results_are_ignored(language, code):
    result = run_tests(LRU_SPEC, language, code, LRU_TESTS)
    assert result.status == "passed", result


ASYNC_RETRY_JS = """
const wait = (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms));

async function retry(fn, attempts, delayMs) {
  for (let i = 0; ; i++) {
    try {
      return { value: fn(), at: clock.now() };
    } catch (error) {
      if (i + 1 >= attempts) throw error;
      await wait(delayMs * 2 ** i);
    }
  }
}
"""


def test_async_retry_awaiting_the_fake_clock_settles():
    result = run_tests(RETRY_SPEC, "javascript", ASYNC_RETRY_JS, RETRY_SPEC.examples)
    assert result.status == "passed", result


ASYNC_DEBOUNCE_JS = DEBOUNCE_CODE["javascript"].replace(
    "this.timer = clock.setTimeout(() => { this.timer = null; this.log.push(value); this.times.push(clock.now()); }, this.waitMs);",
    "this.timer = clock.setTimeout(() => { this.timer = null; Promise.resolve().then(() => "
    "{ this.log.push(value); this.times.push(clock.now()); }); }, this.waitMs);",
)


def test_promise_callbacks_run_during_advance_steps():
    assert "Promise.resolve" in ASYNC_DEBOUNCE_JS
    result = run_tests(DEBOUNCE_SPEC, "javascript", ASYNC_DEBOUNCE_JS, DEBOUNCE_SPEC.examples)
    assert result.status == "passed", result


# ---- SQL ---------------------------------------------------------------------------

EMPLOYEES_SQL = """
CREATE TABLE employees (id int PRIMARY KEY, name text NOT NULL, dept text NOT NULL, salary numeric(10, 2) NOT NULL);
INSERT INTO employees VALUES (1, 'Ada', 'eng', 120000.50), (2, 'Grace', 'eng', 95000), (3, 'Linus', 'ops', 70000);
"""
TOP_PAID = [["Ada", 120000.5], ["Grace", 95000], ["Linus", 70000]]
SQL_SPEC = parse_execution_spec(
    {
        "kind": "sql",
        "languages": ["sql"],
        "schema_sql": EMPLOYEES_SQL,
        "examples": [
            {"name": "top_paid", "expected_rows": TOP_PAID, "order_matters": True},
            {
                "name": "after_raise",
                "seed_sql": "UPDATE employees SET salary = 130000 WHERE name = 'Linus';",
                "expected_rows": [["Linus", 130000], ["Ada", 120000.5], ["Grace", 95000]],
                "order_matters": True,
            },
            # The seed above must not leak into later tests.
            {"name": "top_paid_again", "expected_rows": TOP_PAID, "order_matters": True},
        ],
        "reference": {"sql": "SELECT name, salary FROM employees ORDER BY salary DESC"},
    }
)
# Dollar quotes and a trailing semicolon, as candidates write them.
GOOD_SQL = "SELECT name, salary\nFROM employees\nWHERE dept <> $$hr$$\nORDER BY salary DESC;\n"
SQL_CONTAINER = "hirdup-sql-sandbox"


def _admin_sql(sql: str) -> subprocess.CompletedProcess:
    """Run ``sql`` in the sandbox as the postgres superuser (test inspection only)."""
    return subprocess.run(
        ["docker", "exec", "-u", "postgres", SQL_CONTAINER, "psql", "-X", "-q", "-A", "-t",
         "-v", "ON_ERROR_STOP=1", "-h", "/var/run/postgresql", "-U", "postgres", "-d", "postgres", "-c", sql],
        capture_output=True, text=True, timeout=30,
    )


def _connect_as(role: str, password: str, database: str) -> subprocess.CompletedProcess:
    """Try to connect the way a run does: OS user nobody, a role and its password."""
    return subprocess.run(
        ["docker", "exec", "-u", "nobody", "-e", "PGPASSWORD", SQL_CONTAINER, "psql", "-X", "-q", "-A", "-t",
         "-h", "/var/run/postgresql", "-U", role, "-d", database, "-c", "SELECT 1"],
        capture_output=True, text=True, timeout=30, env={**os.environ, "PGPASSWORD": password},
    )


def _run_objects() -> list[str]:
    done = _admin_sql(
        "SELECT datname FROM pg_database WHERE datname LIKE 'run\\_%' "
        "UNION ALL SELECT rolname FROM pg_roles WHERE rolname LIKE 'run\\_%'"
    )
    assert done.returncode == 0, done.stderr
    return done.stdout.split()


def test_sql_select_passes():
    result = run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples)
    assert result.status == "passed", result
    assert result.passed_count == 3
    assert [t.name for t in result.test_results] == ["top_paid", "after_raise", "top_paid_again"]
    # numeric(10, 2) arrives as a JSON number: 120000.50 compares equal to 120000.5
    assert json.loads(result.test_results[0].actual_output) == TOP_PAID


def test_sql_wrong_rows_fail():
    result = run_tests(SQL_SPEC, "sql", "SELECT name, salary FROM employees WHERE dept = 'eng' ORDER BY salary DESC", SQL_SPEC.examples)
    assert result.status == "failed", result
    assert result.passed_count == 0
    first = result.test_results[0]
    assert json.loads(first.actual_output) == [["Ada", 120000.5], ["Grace", 95000]]
    assert json.loads(first.expected_output) == TOP_PAID

    broken = run_tests(SQL_SPEC, "sql", "SELECT nme FROM employees", SQL_SPEC.examples)
    assert broken.status == "failed", broken
    assert 'column "nme" does not exist' in broken.test_results[0].error


def test_sql_order_matters_flag():
    expected = [["Linus"], ["Grace"], ["Ada"]]
    spec = parse_execution_spec(
        {
            "kind": "sql",
            "languages": ["sql"],
            "schema_sql": EMPLOYEES_SQL,
            "examples": [
                {"name": "ordered", "expected_rows": expected, "order_matters": True},
                {"name": "any_order", "expected_rows": expected},
            ],
            "reference": {"sql": "SELECT name FROM employees ORDER BY salary"},
        }
    )
    ascending = run_tests(spec, "sql", "SELECT name FROM employees ORDER BY salary", spec.examples)
    assert ascending.status == "passed", ascending
    descending = run_tests(spec, "sql", "SELECT name FROM employees ORDER BY salary DESC", spec.examples)
    assert descending.status == "failed", descending
    assert [t.passed for t in descending.test_results] == [False, True]


def test_sql_statement_timeout():
    start = time.monotonic()
    result = run_tests(SQL_SPEC, "sql", "SELECT pg_sleep(10)", SQL_SPEC.examples)
    elapsed = time.monotonic() - start
    assert result.status == "timeout", result
    assert elapsed < 5, elapsed
    assert result.passed_count == 0


def test_sql_test_set_shares_the_5s_run_deadline():
    # Every test stays under the 3 s statement timeout; together they pass 5 s.
    tests = [{"name": f"slow_{i}", "expected_rows": [[""]]} for i in range(4)]
    start = time.monotonic()
    result = run_tests(SQL_SPEC, "sql", "SELECT pg_sleep(2)::text", tests)
    elapsed = time.monotonic() - start
    assert result.status == "timeout", result
    assert elapsed < 6.5, elapsed
    assert _run_objects() == []


def test_sql_cannot_touch_other_run():
    sql_runner.ensure_sql_sandbox()
    other = sql_runner._create_run(SQL_SPEC, SQL_SPEC.examples, sql_runner._new_tag())
    try:
        result = run_tests(SQL_SPEC, "sql", f"SELECT name, salary FROM {other.databases[0]}.public.employees ORDER BY salary DESC", SQL_SPEC.examples)
        assert result.status == "failed", result
        assert result.passed_count == 0
        assert "cross-database references" in result.test_results[0].error

        mine = sql_runner._create_run(SQL_SPEC, SQL_SPEC.examples[:1], sql_runner._new_tag())
        try:
            assert _connect_as(mine.role, mine.password, mine.databases[0]).returncode == 0
            for database in (other.databases[0], "postgres", "template1"):
                done = _connect_as(mine.role, mine.password, database)
                assert done.returncode != 0, database
                assert "permission denied for database" in done.stderr, done.stderr
            # Without the admin's OS user there is no way in as the superuser.
            done = _connect_as("postgres", mine.password, "postgres")
            assert done.returncode != 0
            assert "authentication failed" in done.stderr, done.stderr
        finally:
            sql_runner._drop_run(mine)
    finally:
        sql_runner._drop_run(other)


def test_sql_database_dropped_after_run():
    assert run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples).status == "passed"
    assert run_tests(SQL_SPEC, "sql", "SELECT pg_sleep(10)", SQL_SPEC.examples).status == "timeout"
    assert _run_objects() == []


def test_sql_psql_meta_commands_and_extra_statements_run_nothing():
    sql_runner.ensure_sql_sandbox()
    victim = f"hirdup_victim_{uuid.uuid4().hex[:12]}"
    token = uuid.uuid4().hex
    # The shell would print the token whole; the query text only ever has it split by ''.
    echo = f"echo {token[:16]}''{token[16:]}"
    assert _admin_sql(f"CREATE DATABASE {victim}").returncode == 0
    try:
        queries = [
            f"SELECT 1 \\! {echo}\n",
            f"SELECT 1;\n\\! {echo}\n",
            f"SELECT name FROM employees \\gexec\n\\o /tmp/{token}\n",
            f"SELECT 1; DROP DATABASE {victim}",
            f"SELECT 1;\n\\c postgres\nDROP DATABASE {victim};\n",
        ]
        for query in queries:
            result = run_tests(SQL_SPEC, "sql", query, SQL_SPEC.examples)
            assert result.status == "failed", (query, result)
            assert result.passed_count == 0
            assert token not in result.model_dump_json(), query
        exists = _admin_sql(f"SELECT count(*) FROM pg_database WHERE datname = '{victim}'")
        assert exists.stdout.strip() == "1", exists
    finally:
        _admin_sql(f"DROP DATABASE IF EXISTS {victim} WITH (FORCE)")


def test_sql_result_size_is_capped():
    result = run_tests(SQL_SPEC, "sql", "SELECT repeat('x', 300000) AS big", SQL_SPEC.examples[:1])
    assert result.status == "failed", result
    assert "more than" in result.test_results[0].error
    assert len(result.model_dump_json()) < 10_000


def test_sql_server_is_restarted_after_it_vanishes():
    sql_runner.ensure_sql_sandbox()
    subprocess.run(["docker", "rm", "-f", SQL_CONTAINER], capture_output=True, check=True, timeout=60)
    result = run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples)
    assert result.status == "passed", result


def test_sql_busy_when_no_slot_frees_up(monkeypatch):
    monkeypatch.setattr(docker_runner, "RUN_SEMAPHORE", threading.BoundedSemaphore(1))
    monkeypatch.setattr(docker_runner, "ACQUIRE_TIMEOUT_S", 0.2)
    docker_runner.RUN_SEMAPHORE.acquire()
    try:
        result = run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples)
    finally:
        docker_runner.RUN_SEMAPHORE.release()
    assert result.status == "busy"


def test_sql_runner_status_reports_sql():
    docker_runner._status_cache = None
    status = docker_runner.runner_status()
    assert "sql" in status["languages"]
    assert docker_runner.SQL_IMAGE not in status["missing_images"]


def test_sql_example_run_under_2s_warm():
    run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples)  # warm-up: the server is started
    start = time.monotonic()
    result = run_tests(SQL_SPEC, "sql", GOOD_SQL, SQL_SPEC.examples)
    elapsed = time.monotonic() - start
    assert result.status == "passed", result
    assert elapsed < 2, elapsed


def test_sql_candidate_session_has_jit_off():
    spec = parse_execution_spec(
        {
            "kind": "sql",
            "languages": ["sql"],
            "schema_sql": "CREATE TABLE t (id int);",
            "examples": [{"name": "jit_setting", "expected_rows": [["off"]]}],
            "reference": {"sql": "SELECT 'off'"},
        }
    )
    result = run_tests(spec, "sql", "SELECT current_setting('jit')", spec.examples)
    assert result.status == "passed", result


def test_sql_recursive_query_on_unanalyzed_tables_is_fast():
    # No ANALYZE anywhere in the spec: the runner analyses the seeded tables itself.
    spec = parse_execution_spec(
        {
            "kind": "sql",
            "languages": ["sql"],
            "schema_sql": "CREATE TABLE nodes (id int PRIMARY KEY, parent_id int REFERENCES nodes (id));",
            "examples": [
                {
                    "name": "walk_the_tree",
                    "seed_sql": (
                        "INSERT INTO nodes SELECT g, CASE WHEN g = 1 THEN NULL ELSE g / 2 END "
                        "FROM generate_series(1, 500) AS g;"
                    ),
                    "expected_rows": [[8, 500]],
                }
            ],
            "reference": {"sql": "SELECT 8, 500"},
        }
    )
    query = (
        "WITH RECURSIVE walk AS (\n"
        "  SELECT id, 0 AS depth FROM nodes WHERE parent_id IS NULL\n"
        "  UNION ALL\n"
        "  SELECT n.id, w.depth + 1 FROM nodes n JOIN walk w ON n.parent_id = w.id\n"
        ") SELECT max(depth), count(*) FROM walk"
    )
    run_tests(spec, "sql", query, spec.examples)  # warm-up: the server is started
    start = time.monotonic()
    result = run_tests(spec, "sql", query, spec.examples)
    elapsed = time.monotonic() - start
    assert result.status == "passed", result
    assert elapsed < 4, elapsed  # smoke test; test_sql_seeded_tables_are_analyzed is the real check


def test_sql_seeded_tables_are_analyzed():
    # reltuples is -1 on PG14+ for a table that was never analysed, so this fails without the runner's ANALYZE.
    spec = parse_execution_spec(
        {
            "kind": "sql",
            "languages": ["sql"],
            "schema_sql": "CREATE TABLE nodes (id int PRIMARY KEY, parent_id int);",
            "examples": [
                {
                    "name": "seeded",
                    "seed_sql": "INSERT INTO nodes SELECT g, g / 2 FROM generate_series(1, 500) AS g;",
                    "expected_rows": [[500]],
                },
                {"name": "unseeded", "expected_rows": [[0]]},
            ],
            "reference": {"sql": "SELECT 500"},
        }
    )
    query = "SELECT reltuples::int FROM pg_class WHERE relname = 'nodes'"
    result = run_tests(spec, "sql", query, spec.examples[:1])
    assert result.status == "passed", result


def _sql_container_id() -> str:
    done = subprocess.run(["docker", "inspect", "-f", "{{.Id}}", SQL_CONTAINER], capture_output=True, text=True, timeout=30)
    return done.stdout.strip()


def test_sql_two_concurrent_large_runs_fit_on_disk():
    # 12 databases per run, two runs at once: the data directory is a small tmpfs, so a large
    # write-ahead log or too small a disk would crash the server ("No space left on device").
    spec = parse_execution_spec(
        {
            "kind": "sql",
            "languages": ["sql"],
            "schema_sql": "CREATE TABLE items (id int PRIMARY KEY, v int NOT NULL);",
            "examples": [
                {
                    "name": f"case_{i}",
                    "seed_sql": f"INSERT INTO items SELECT g, g * {i} FROM generate_series(1, 200) AS g;",
                    "expected_rows": [[200 * (200 + 1) // 2 * i]],
                }
                for i in range(1, 13)
            ],
            "reference": {"sql": "SELECT sum(v) FROM items"},
        }
    )
    query = "SELECT sum(v)::bigint FROM items"
    run_tests(spec, "sql", query, spec.examples[:1])  # warm-up: the server is started
    before = _sql_container_id()
    assert before
    results: list = []
    threads = [
        threading.Thread(target=lambda: results.append(run_tests(spec, "sql", query, spec.examples)))
        for _ in range(2)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert [r.status for r in results] == ["passed", "passed"], results
    assert _sql_container_id() == before
