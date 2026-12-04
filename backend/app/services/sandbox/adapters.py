"""Java and C++ call adapters, generated from a question's signature or methods.

Java and C++ need typed arguments, so the server generates a small source file
that decodes each test's JSON arguments into the declared types and calls the
candidate's code: ``HirdupCall.java`` for Java, ``main.cpp`` (which includes the
candidate's ``solution.cpp``) for C++. The harnesses baked into those images
compile it with the solution under a separate compile budget.
"""
from __future__ import annotations

import re
from typing import Literal

from app.services.sandbox.spec import _split_top_level

_IDENTIFIER = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")

# ---- Java and C++ call adapters ----------------------------------------------------
#
# Type mapping (the starter code for each language follows it):
#   int -> long / long (int64) float -> double / double      string -> String / std::string
#   bool -> boolean / bool     list<T> -> List<T> / std::vector<T>
#   map<string,T> -> Map<String,T> / std::map<std::string,T>
#   T? -> Optional<T> / std::optional<T>
#   tree (level-order list with nulls) -> List<Long> / std::vector<std::optional<long>>
#   callback<T> (parameters only) -> java.util.function.Supplier<T> / std::function<T()>;
#     calling it throws Harness.CallbackFailure / hirdup::CallbackFailure while it is
#     scripted to fail
#   void (method returns only) -> void / void
#   object{...} -> a record / struct named by its place: the return value's is
#   ``Result``, a parameter's is its name in PascalCase, a field's object appends
#   the field name and a list or map element appends ``Item`` (e.g. ``OrderLinesItem``).
# Java calls ``new Solution().<function>(...)`` (a static method works too);
# C++ calls the free function ``<function>(...)``. For a class question, the
# constructor step builds one instance of ``class_name`` (Java: ``new C(...)``,
# C++: ``std::make_unique<C>(...)``) and each method step calls it on that instance.

# Record names never shadow what the generated code or candidates rely on; the same
# names are used in both languages so switching language keeps them.
_RESERVED_RECORD_NAMES = frozenset({
    "ArrayList", "Arrays", "Boolean", "Character", "Class", "Collection", "Collections", "Deque",
    "Double", "Error", "Exception", "HashMap", "HashSet", "Harness", "HirdupCall", "Integer",
    "Iterable", "Iterator", "LinkedHashMap", "LinkedList", "List", "Long", "Map", "Math", "Number",
    "Object", "Objects", "Optional", "Override", "Queue", "Record", "Set", "Solution", "Stack",
    "String", "StringBuilder", "System", "Thread", "TreeMap", "TreeSet", "Vector", "Void",
    "Clock", "CallbackFailure", "Supplier", "Runnable",  # the fake clock and callbacks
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
_CALLBACK = re.compile(r"callback<(.*)>", re.DOTALL)


def _pascal(name: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", name)
    text = "".join(word[:1].upper() + word[1:] for word in words) or "Arg"
    return text if text[0].isalpha() else "T" + text


class _Types:
    """Parses signature types into nodes and names their ``object{...}`` records.

    A node is ``("int",)`` and the like, ``("void",)``, ``("opt"|"list"|"map"|"callback",
    inner)`` or ``("record", name)``. ``records`` lists each record's fields, nested ones first.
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
        if t in _SCALARS or t == "void":
            return (t,)
        callback = _CALLBACK.fullmatch(t)
        if callback:
            return ("callback", self.parse(callback.group(1), hint + "Item"))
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
    if kind == "void":
        return "void"
    if kind == "tree":
        return "List<Long>"
    if kind == "callback":
        return f"java.util.function.Supplier<{_java_type(node[1], True)}>"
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
              "tree": "std::vector<std::optional<long>>", "void": "void"}
    if kind in simple:
        return simple[kind]
    if kind == "callback":
        return f"std::function<{_cpp_type(node[1])}()>"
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
        if node[0] in ("opt", "list", "map", "callback"):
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
        elif kind == "callback":
            body = f"        return Harness.failsThen(v, {inner[0]}(Harness.callbackReturns(v)));\n"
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
        elif kind == "callback":
            body = f'    return hirdup::fails_then(v.callback_fail_times(), {inner[0]}(v.get("returns")));\n'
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
        + _CPP_CLASS_STUBS
    )




# harness.o links against every entry point, so each adapter defines the ones its
# question kind does not use as stubs.
_CPP_CLASS_STUBS = (
    "\nvoid hirdup_construct(const hirdup::Value&) {\n"
    '    throw std::logic_error("this is a function question: there is no class to construct");\n'
    "}\n"
    "\nvoid hirdup_invoke(const std::string&, const hirdup::Value&, hirdup::Out) {\n"
    '    throw std::logic_error("this is a function question: there is no class to call");\n'
    "}\n"
)
_CPP_FUNCTION_STUB = (
    "\nvoid hirdup_call(const hirdup::Value&, hirdup::Out) {\n"
    '    throw std::logic_error("this is a class question: there is no function to call");\n'
    "}\n"
)


def generate_class_adapter(language: Literal["java", "cpp"], class_name: str, methods: dict[str, dict]) -> str:
    """Source that builds one instance of the candidate's ``class_name`` at a test's
    constructor step and calls its methods at later steps: ``HirdupCall.java`` for Java
    (``construct(args)``, ``invoke(method, args)``), ``main.cpp`` for C++
    (``hirdup_construct``, ``hirdup_invoke``).

    Raises ``ValueError`` for a type the language cannot express, and for a class or
    method name that is not a plain identifier or is reserved in that language.
    """
    reserved = {"java": _JAVA_RESERVED_FIELDS, "cpp": _CPP_RESERVED_FIELDS}.get(language)
    if reserved is None:
        raise ValueError(f"no call adapter for {language}")
    if (not isinstance(class_name, str) or not _ASCII_IDENTIFIER.fullmatch(class_name)
            or class_name in reserved or class_name in _RESERVED_RECORD_NAMES):
        raise ValueError(f"class name {class_name!r} cannot be used in {language}")
    for name in methods:
        if name != "constructor" and (not _ASCII_IDENTIFIER.fullmatch(name) or name in reserved):
            raise ValueError(f"method name {name!r} cannot be called from {language}")

    types = _Types(reserved, "Java" if language == "java" else "C++")
    types._taken.add(class_name)
    constructor = [types.parse(p["type"], _pascal(p["name"])) for p in methods.get("constructor", {}).get("params", [])]
    calls: list[tuple[str, bool, list[tuple]]] = []  # (method, returns void, param nodes)
    for name, method in methods.items():
        if name == "constructor":
            continue
        returns = types.parse(method.get("returns", "void"), _pascal(name) + "Result")
        params = [types.parse(p["type"], _pascal(p["name"])) for p in method.get("params", [])]
        calls.append((name, returns == ("void",), params))
    decoders = _Decoders(language, dict(types.records))
    if language == "java":
        return _java_class_adapter(class_name, types, decoders, constructor, calls)
    return _cpp_class_adapter(class_name, types, decoders, constructor, calls)


def _decode_locals(decoders: _Decoders, params: list[tuple], indent: str, language: str) -> str:
    render = _java_type if language == "java" else _cpp_type
    get = "args.get" if language == "java" else "args.at"
    return "".join(
        f"{indent}{render(node)} a{i} = {decoders.name(node)}({get}({i}));\n" for i, node in enumerate(params)
    )


def _arguments(params: list[tuple]) -> str:
    return ", ".join(f"a{i}" for i in range(len(params)))


def _java_class_adapter(class_name: str, types: _Types, decoders: _Decoders,
                        constructor: list[tuple], calls: list[tuple[str, bool, list[tuple]]]) -> str:
    construct = (
        f"        Harness.arity(args, {len(constructor)});\n"
        + _decode_locals(decoders, constructor, "        ", "java")
        + "        instance = null;\n"
        f"        instance = new {class_name}({_arguments(constructor)});\n"
    )
    cases = ""
    for name, void, params in calls:
        call = f"target.{name}({_arguments(params)})"
        cases += (
            f'            case "{name}": {{\n'
            f"                Harness.arity(args, {len(params)});\n"
            + _decode_locals(decoders, params, "                ", "java")
            + (f"                {call};\n                return null;\n" if void else f"                return {call};\n")
            + "            }\n"
        )
    records = "".join(
        f"record {name}({', '.join(f'{_java_type(t)} {field}' for field, t in fields)}) {{}}\n"
        for name, fields in types.records
    )
    return (
        "// Generated by HirdUp from the question's methods: builds the candidate's class at\n"
        "// each test's constructor step and calls its methods. Records here are what\n"
        "// object{...} types map to.\n"
        "import java.util.*;\n\n"
        f"{records}{chr(10) if records else ''}"
        "public final class HirdupCall {\n"
        "    private HirdupCall() {}\n\n"
        f"    private static {class_name} instance;\n\n"
        "    public static Object construct(List<Object> args) throws Throwable {\n"
        f"{construct}"
        "        return null;\n"
        "    }\n\n"
        "    public static Object invoke(String method, List<Object> args) throws Throwable {\n"
        f"        {class_name} target = instance;\n"
        "        if (target == null) {\n"
        '            throw new IllegalStateException("the constructor did not run");\n'
        "        }\n"
        "        switch (method) {\n"
        f"{cases}"
        "            default:\n"
        '                throw new Harness.BadInput("unknown method " + method);\n'
        "        }\n"
        "    }\n\n"
        + "\n".join(decoders.functions)
        + "}\n"
    )


def _cpp_class_adapter(class_name: str, types: _Types, decoders: _Decoders,
                       constructor: list[tuple], calls: list[tuple[str, bool, list[tuple]]]) -> str:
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
    construct = (
        f"    args.expect_size({len(constructor)});\n"
        + _decode_locals(decoders, constructor, "    ", "cpp")
        + "    hirdup_instance.reset();\n"
        f"    hirdup_instance = std::make_unique<{class_name}>({_arguments(constructor)});\n"
    )
    branches = ""
    for name, void, params in calls:
        call = f"target.{name}({_arguments(params)})"
        branches += (
            f'    if (method == "{name}") {{\n'
            f"        args.expect_size({len(params)});\n"
            + _decode_locals(decoders, params, "        ", "cpp")
            + (f"        {call};\n        out.set_null();\n" if void else f"        hirdup::encode(out, {call});\n")
            + "        return;\n"
            "    }\n"
        )
    return (
        '#include "hirdup_pch.hpp"  // precompiled <bits/stdc++.h>: must stay the first line\n'
        '#include "hirdup.hpp"\n\n'
        "// Generated by HirdUp from the question's methods. Structs here are what\n"
        "// object{...} types map to; the candidate's solution.cpp is included below.\n"
        f"{structs}"
        + (f"namespace hirdup {{\n{encoders}}}  // namespace hirdup\n\n" if encoders else "")
        + "#define main hirdup_candidate_main  // a main() written for local testing is ignored\n"
        '#include "solution.cpp"\n'
        "#undef main\n\n"
        + "\n".join(decoders.functions)
        + f"\nstatic std::unique_ptr<{class_name}> hirdup_instance;\n"
        "\nvoid hirdup_construct(const hirdup::Value& args) {\n"
        f"{construct}"
        "}\n"
        "\nvoid hirdup_invoke(const std::string& method, const hirdup::Value& args, hirdup::Out out) {\n"
        '    if (!hirdup_instance) throw std::logic_error("the constructor did not run");\n'
        f"    {class_name}& target = *hirdup_instance;\n"
        f"{branches}"
        '    throw hirdup::BadInput("unknown method " + method);\n'
        "}\n"
        + _CPP_FUNCTION_STUB
    )
