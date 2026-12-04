"""Run a candidate's code against tests in the sandbox and judge the results.

The container only ever sees each test's index, name and arguments: expected values,
``raises`` flags and reference code stay on the server, where results are
compared with ``values_equal``.

Java and C++ need typed arguments, so ``generate_call_adapter`` turns the
signature into a small source file that decodes each argument and calls the
candidate's code; the harnesses baked into those images compile it with the
solution under a separate compile budget.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Literal

from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services.sandbox import docker_runner
from app.services.sandbox.compare import values_equal
from app.services.sandbox.docker_runner import ContainerResult, RunnerBusy, RunnerOffline
from app.services.sandbox.spec import ExecutionSpec, Language, _split_top_level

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
    if language == "java":
        files = {
            "Solution.java": code,
            "HirdupCall.java": generate_call_adapter("java", spec.signature or {}, name),
            "tests.json": tests_json,
        }
        # harness.jar and the JVM flags are baked into the image (images/java/Dockerfile).
        run = f"exec java $HIRDUP_JAVA_FLAGS -cp /opt/hirdup/harness.jar Harness /work/src /work/classes {COMPILE_TIMEOUT_S:g} {RUN_TIMEOUT_S:g}"
        return files, ["sh", "-c", run]
    if language == "cpp":
        files = {
            "main.cpp": generate_call_adapter("cpp", spec.signature or {}, name),
            "solution.cpp": code,
            "tests.json": tests_json,
        }
        return files, ["sh", "-c", _CPP_SCRIPT]
    raise ValueError(f"no harness for {language}")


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


# ---- Java and C++ call adapters ----------------------------------------------------
#
# Type mapping (the starter code for each language follows it):
#   int -> long / long (int64) float -> double / double      string -> String / std::string
#   bool -> boolean / bool     list<T> -> List<T> / std::vector<T>
#   map<string,T> -> Map<String,T> / std::map<std::string,T>
#   T? -> Optional<T> / std::optional<T>
#   tree (level-order list with nulls) -> List<Long> / std::vector<std::optional<long>>
#   object{...} -> a record / struct named by its place: the return value's is
#   ``Result``, a parameter's is its name in PascalCase, a field's object appends
#   the field name and a list or map element appends ``Item`` (e.g. ``OrderLinesItem``).
# Java calls ``new Solution().<function>(...)`` (a static method works too);
# C++ calls the free function ``<function>(...)``.

# Record names never shadow what the generated code or candidates rely on; the same
# names are used in both languages so switching language keeps them.
_RESERVED_RECORD_NAMES = frozenset({
    "ArrayList", "Arrays", "Boolean", "Character", "Class", "Collection", "Collections", "Deque",
    "Double", "Error", "Exception", "HashMap", "HashSet", "Harness", "HirdupCall", "Integer",
    "Iterable", "Iterator", "LinkedHashMap", "LinkedList", "List", "Long", "Map", "Math", "Number",
    "Object", "Objects", "Optional", "Override", "Queue", "Record", "Set", "Solution", "Stack",
    "String", "StringBuilder", "System", "Thread", "TreeMap", "TreeSet", "Vector", "Void",
    "BUFSIZ", "EOF", "NULL",  # C macros
})
_JAVA_RESERVED_FIELDS = frozenset("""
    abstract assert boolean break byte case catch char class const continue default do double else
    enum extends final finally float for goto if implements import instanceof int interface long
    native new package private protected public return short static strictfp super switch
    synchronized this throw throws transient try void volatile while true false null _
    clone finalize getClass hashCode notify notifyAll toString wait
""".split())
_CPP_RESERVED_FIELDS = frozenset("""
    alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t char16_t
    char32_t class compl concept const consteval constexpr constinit const_cast continue co_await
    co_return co_yield decltype default delete do double dynamic_cast else enum explicit export
    extern false float for friend goto if inline int long main mutable namespace new noexcept not
    not_eq nullptr operator or or_eq private protected public register reinterpret_cast requires
    return short signed sizeof static static_assert static_cast struct switch template this
    thread_local throw true try typedef typeid typename union unsigned using virtual void volatile
    wchar_t while xor xor_eq
    errno EOF NULL stdin stdout stderr assert offsetof setjmp va_arg va_start va_end
    BUFSIZ FILENAME_MAX RAND_MAX EXIT_SUCCESS EXIT_FAILURE CHAR_BIT SIZE_MAX
    INT_MIN INT_MAX UINT_MAX LONG_MIN LONG_MAX ULONG_MAX LLONG_MIN LLONG_MAX ULLONG_MAX
""".split())  # keywords, main (renamed around solution.cpp) and libc macros
_ASCII_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_SCALARS = ("int", "float", "string", "bool", "tree")


def _pascal(name: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", name)
    text = "".join(word[:1].upper() + word[1:] for word in words) or "Arg"
    return text if text[0].isalpha() else "T" + text


class _Types:
    """Parses signature types into nodes and names their ``object{...}`` records.

    A node is ``("int",)`` and the like, ``("opt"|"list"|"map", inner)`` or
    ``("record", name)``. ``records`` lists each record's fields, nested ones first.
    """

    def __init__(self, reserved_fields: frozenset[str], language: str) -> None:
        self.records: list[tuple[str, list[tuple[str, tuple]]]] = []
        self._taken: set[str] = set()
        self._reserved_fields = reserved_fields
        self._language = language

    def parse(self, text: str, hint: str) -> tuple:
        t = text.strip()
        if t.endswith("?"):
            return ("opt", self.parse(t[:-1], hint))
        if t in _SCALARS:
            return (t,)
        if t.startswith("list<") and t.endswith(">"):
            return ("list", self.parse(t[5:-1], hint + "Item"))
        if t.startswith("map<") and t.endswith(">"):
            parts = _split_top_level(t[4:-1], ",")
            if len(parts) != 2 or parts[0].strip() != "string":
                raise ValueError(f"map keys must be string in type {text!r}")
            return ("map", self.parse(parts[1], hint + "Item"))
        if t.startswith("object{") and t.endswith("}"):
            name = self._claim(hint)
            fields = []
            for item in _split_top_level(t[7:-1], ","):
                field, _, field_type = item.partition(":")
                field = field.strip()
                if not _ASCII_IDENTIFIER.fullmatch(field) or field in self._reserved_fields:
                    raise ValueError(f"object field {field!r} cannot be used as a {self._language} name")
                fields.append((field, self.parse(field_type, name + _pascal(field))))
            self.records.append((name, fields))
            return ("record", name)
        raise ValueError(f"unknown type {text!r}")

    def _claim(self, hint: str) -> str:
        base = hint + "Value" if hint in _RESERVED_RECORD_NAMES else hint
        name, n = base, 2
        while name in self._taken:
            name, n = f"{base}{n}", n + 1
        self._taken.add(name)
        return name


def _signature_types(signature: dict, reserved_fields: frozenset[str], language: str) -> tuple[_Types, list[tuple]]:
    types = _Types(reserved_fields, language)
    types.parse(signature.get("returns", "int"), "Result")  # the return value owns "Result"
    params = [types.parse(p["type"], _pascal(p["name"])) for p in signature.get("params", [])]
    return types, params


def _java_type(node: tuple, boxed: bool = False) -> str:
    kind = node[0]
    if kind in ("int", "float", "bool"):
        primitive, box = {"int": ("long", "Long"), "float": ("double", "Double"), "bool": ("boolean", "Boolean")}[kind]
        return box if boxed else primitive
    if kind == "string":
        return "String"
    if kind == "tree":
        return "List<Long>"
    if kind == "opt":
        return f"Optional<{_java_type(node[1], True)}>"
    if kind == "list":
        return f"List<{_java_type(node[1], True)}>"
    if kind == "map":
        return f"Map<String, {_java_type(node[1], True)}>"
    return node[1]


def _cpp_type(node: tuple) -> str:
    kind = node[0]
    simple = {"int": "long", "float": "double", "string": "std::string", "bool": "bool",
              "tree": "std::vector<std::optional<long>>"}
    if kind in simple:
        return simple[kind]
    if kind == "opt":
        return f"std::optional<{_cpp_type(node[1])}>"
    if kind == "list":
        return f"std::vector<{_cpp_type(node[1])}>"
    if kind == "map":
        return f"std::map<std::string, {_cpp_type(node[1])}>"
    return node[1]


class _Decoders:
    """One generated decoder function per distinct type, in dependency order."""

    def __init__(self, language: str, records: dict[str, list[tuple[str, tuple]]]) -> None:
        self.language = language
        self.records = records
        self.names: dict[tuple, str] = {}
        self.functions: list[str] = []

    def name(self, node: tuple) -> str:
        if node in self.names:
            return self.names[node]
        inner = [self.name(n) for n in self._children(node)]  # define dependencies first
        fn = f"d{len(self.names)}" if self.language == "java" else f"hirdup_d{len(self.names)}"
        self.names[node] = fn
        render = self._java if self.language == "java" else self._cpp
        self.functions.append(render(node, fn, inner))
        return fn

    def _children(self, node: tuple) -> list[tuple]:
        if node[0] in ("opt", "list", "map"):
            return [node[1]]
        if node[0] == "record":
            return [field_type for _, field_type in self.records[node[1]]]
        return []

    def _java(self, node: tuple, fn: str, inner: list[str]) -> str:
        kind, java = node[0], _java_type(node)
        head = f"    private static {java} {fn}(Object v) {{\n"
        scalar = {"int": "Harness.toLong(v)", "float": "Harness.toDouble(v)", "string": "Harness.toStr(v)", "bool": "Harness.toBool(v)"}
        if kind in scalar:
            body = f"        return {scalar[kind]};\n"
        elif kind == "tree":
            body = ("        List<Long> out = new ArrayList<>();\n"
                    "        for (Object e : Harness.toList(v)) out.add(e == null ? null : Harness.toLong(e));\n"
                    "        return out;\n")
        elif kind == "opt":
            body = f"        return v == null ? Optional.empty() : Optional.of({inner[0]}(v));\n"
        elif kind == "list":
            body = (f"        {java} out = new ArrayList<>();\n"
                    f"        for (Object e : Harness.toList(v)) out.add({inner[0]}(e));\n"
                    "        return out;\n")
        elif kind == "map":
            body = (f"        {java} out = new LinkedHashMap<>();\n"
                    f"        for (Map.Entry<String, Object> e : Harness.toMap(v).entrySet()) out.put(e.getKey(), {inner[0]}(e.getValue()));\n"
                    "        return out;\n")
        else:
            args = ", ".join(f'{dec}(Harness.field(m, "{field}"))' for dec, (field, _) in zip(inner, self.records[node[1]]))
            body = f"        Map<String, Object> m = Harness.toMap(v);\n        return new {java}({args});\n"
        return head + body + "    }\n"

    def _cpp(self, node: tuple, fn: str, inner: list[str]) -> str:
        kind, cpp = node[0], _cpp_type(node)
        head = f"static {cpp} {fn}(const hirdup::Value& v) {{\n"
        scalar = {"int": "v.as_long()", "float": "v.as_double()", "string": "v.as_string()", "bool": "v.as_bool()"}
        if kind in scalar:
            body = f"    return {scalar[kind]};\n"
        elif kind == "tree":
            body = (f"    {cpp} out;\n"
                    "    for (std::size_t i = 0, n = v.size(); i < n; ++i) {\n"
                    "        hirdup::Value e = v.at(i);\n"
                    "        out.push_back(e.is_null() ? std::nullopt : std::optional<long>(e.as_long()));\n"
                    "    }\n"
                    "    return out;\n")
        elif kind == "opt":
            body = f"    if (v.is_null()) return std::nullopt;\n    return {inner[0]}(v);\n"
        elif kind == "list":
            body = (f"    {cpp} out;\n"
                    f"    for (std::size_t i = 0, n = v.size(); i < n; ++i) out.push_back({inner[0]}(v.at(i)));\n"
                    "    return out;\n")
        elif kind == "map":
            body = (f"    {cpp} out;\n"
                    f"    for (const std::string& key : v.keys()) out.emplace(key, {inner[0]}(v.get(key)));\n"
                    "    return out;\n")
        else:
            args = ", ".join(f'{dec}(v.get("{field}"))' for dec, (field, _) in zip(inner, self.records[node[1]]))
            body = f"    return {cpp}{{{args}}};\n"
        return head + body + "}\n"


def generate_call_adapter(language: Literal["java", "cpp"], signature: dict, function_name: str) -> str:
    """Source that decodes a test's JSON arguments into the signature's types and calls
    the candidate's ``function_name``: ``HirdupCall.java`` for Java, ``main.cpp`` for C++.

    Raises ``ValueError`` for a type the language cannot express, and for a function
    name that is not a plain identifier or is reserved in that language.
    """
    reserved = {"java": _JAVA_RESERVED_FIELDS, "cpp": _CPP_RESERVED_FIELDS}.get(language, frozenset())
    if not isinstance(function_name, str) or not _IDENTIFIER.fullmatch(function_name) or function_name in reserved:
        raise ValueError(f"function name {function_name!r} cannot be called from {language}")
    if language == "java":
        return _java_adapter(signature, function_name)
    if language == "cpp":
        return _cpp_adapter(signature, function_name)
    raise ValueError(f"no call adapter for {language}")


def _java_adapter(signature: dict, function_name: str) -> str:
    types, params = _signature_types(signature, _JAVA_RESERVED_FIELDS, "Java")
    decoders = _Decoders("java", dict(types.records))
    calls = [decoders.name(node) for node in params]
    records = "".join(
        f"record {name}({', '.join(f'{_java_type(t)} {field}' for field, t in fields)}) {{}}\n"
        for name, fields in types.records
    )
    locals_ = "".join(
        f"        {_java_type(node)} a{i} = {fn}(args.get({i}));\n" for i, (node, fn) in enumerate(zip(params, calls))
    )
    arguments = ", ".join(f"a{i}" for i in range(len(params)))
    return (
        "// Generated by HirdUp from the question's signature: decodes each test's arguments\n"
        "// and calls Solution. Records here are what object{...} types map to.\n"
        "import java.util.*;\n\n"
        f"{records}{chr(10) if records else ''}"
        "public final class HirdupCall {\n"
        "    private HirdupCall() {}\n\n"
        "    public static Object call(List<Object> args) throws Throwable {\n"
        f"        Harness.arity(args, {len(params)});\n"
        f"{locals_}"
        f"        return new Solution().{function_name}({arguments});\n"
        "    }\n\n"
        + "\n".join(decoders.functions)
        + "}\n"
    )


def _cpp_adapter(signature: dict, function_name: str) -> str:
    types, params = _signature_types(signature, _CPP_RESERVED_FIELDS, "C++")
    decoders = _Decoders("cpp", dict(types.records))
    structs = "".join(
        f"struct {name} {{\n" + "".join(f"    {_cpp_type(t)} {field};\n" for field, t in fields) + "};\n\n"
        for name, fields in types.records
    )
    encoders = "".join(
        f"inline void encode(Out out, const {name}& value) {{\n    out.make_object();\n"
        + "".join(f'    encode(out.field("{field}"), value.{field});\n' for field, _ in fields)
        + "}\n"
        for name, fields in types.records
    )
    calls = [decoders.name(node) for node in params]
    locals_ = "".join(
        f"    {_cpp_type(node)} a{i} = {fn}(args.at({i}));\n" for i, (node, fn) in enumerate(zip(params, calls))
    )
    arguments = ", ".join(f"a{i}" for i in range(len(params)))
    return (
        '#include "hirdup_pch.hpp"  // precompiled <bits/stdc++.h>: must stay the first line\n'
        '#include "hirdup.hpp"\n\n'
        "// Generated by HirdUp from the question's signature. Structs here are what\n"
        "// object{...} types map to; the candidate's solution.cpp is included below.\n"
        f"{structs}"
        + (f"namespace hirdup {{\n{encoders}}}  // namespace hirdup\n\n" if encoders else "")
        + "#define main hirdup_candidate_main  // a main() written for local testing is ignored\n"
        '#include "solution.cpp"\n'
        "#undef main\n\n"
        + "\n".join(decoders.functions)
        + "\nvoid hirdup_call(const hirdup::Value& args, hirdup::Out out) {\n"
        f"    args.expect_size({len(params)});\n"
        f"{locals_}"
        f"    hirdup::encode(out, {function_name}({arguments}));\n"
        "}\n"
    )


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
        run: ContainerResult = docker_runner.run_container(language, files, command, timeout_s=_time_limit(language))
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
