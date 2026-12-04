"""Java and C++ call adapters generated from a signature (no Docker needed).

The adapter decodes each JSON argument into the declared type and calls the
candidate's code; these tests pin the type mapping the starter code relies on.
"""
import pytest

from app.services.sandbox.executor import generate_call_adapter


def _sig(returns: str, *types: str) -> dict:
    return {"params": [{"name": f"p{i}", "type": t} for i, t in enumerate(types)], "returns": returns}


@pytest.mark.parametrize(
    "type_str,java,cpp",
    [
        ("int", "int", "long"),
        ("float", "double", "double"),
        ("string", "String", "std::string"),
        ("bool", "boolean", "bool"),
        ("list<int>", "List<Integer>", "std::vector<long>"),
        ("list<list<string>>", "List<List<String>>", "std::vector<std::vector<std::string>>"),
        ("map<string,int>", "Map<String, Integer>", "std::map<std::string, long>"),
        ("map<string, list<float>>", "Map<String, List<Double>>", "std::map<std::string, std::vector<double>>"),
        ("int?", "Optional<Integer>", "std::optional<long>"),
        ("list<bool?>", "List<Optional<Boolean>>", "std::vector<std::optional<bool>>"),
        ("tree", "List<Integer>", "std::vector<std::optional<long>>"),
    ],
)
def test_argument_types_per_family(type_str, java, cpp):
    java_src = generate_call_adapter("java", _sig("int", type_str), "solve")
    cpp_src = generate_call_adapter("cpp", _sig("int", type_str), "solve")
    assert f"{java} a0 = " in java_src
    assert f"{cpp} a0 = " in cpp_src


def test_java_calls_a_solution_instance_with_positional_locals():
    src = generate_call_adapter("java", _sig("int", "int", "string", "bool"), "add")
    assert "public final class HirdupCall" in src
    assert "return new Solution().add(a0, a1, a2);" in src
    assert "Harness.arity(args, 3);" in src


def test_cpp_calls_a_free_function_and_includes_the_solution_after_the_prelude():
    src = generate_call_adapter("cpp", _sig("int", "int", "int"), "add")
    assert src.index('#include "hirdup_pch.hpp"') == 0  # the precompiled header must come first
    assert src.index("#define main hirdup_candidate_main") < src.index('#include "solution.cpp"')
    assert "hirdup::encode(out, add(a0, a1));" in src


def test_object_return_becomes_a_record_or_struct():
    sig = _sig("object{items:list<int>,total:int}", "list<int>")
    java = generate_call_adapter("java", sig, "summarize")
    cpp = generate_call_adapter("cpp", sig, "summarize")
    assert "record Result(List<Integer> items, int total) {}" in java
    assert "struct Result {\n    std::vector<long> items;\n    long total;\n};" in cpp
    assert 'encode(out.field("items"), value.items);' in cpp


def test_nested_and_parameter_objects_get_path_names():
    sig = {
        "params": [{"name": "order", "type": "object{id:int,lines:list<object{sku:string,qty:int}>}"}],
        "returns": "object{ok:bool,owner:object{name:string}?}",
    }
    java = generate_call_adapter("java", sig, "check")
    cpp = generate_call_adapter("cpp", sig, "check")
    assert "record Order(int id, List<OrderLinesItem> lines) {}" in java
    assert "record OrderLinesItem(String sku, int qty) {}" in java
    assert "record Result(boolean ok, Optional<ResultOwner> owner) {}" in java
    assert "record ResultOwner(String name) {}" in java
    assert "Order a0 = " in java
    # C++ structs are declared before use: nested ones first.
    assert cpp.index("struct OrderLinesItem {") < cpp.index("struct Order {")
    assert cpp.index("struct ResultOwner {") < cpp.index("struct Result {")
    assert "std::optional<ResultOwner> owner;" in cpp


def test_record_names_avoid_clashes():
    sig = {"params": [{"name": "list", "type": "object{a:int}"}, {"name": "result", "type": "object{b:int}"}],
           "returns": "object{c:int}"}
    java = generate_call_adapter("java", sig, "f")
    assert "record ListValue(int a) {}" in java  # never shadows java.util.List
    assert "record Result(int c) {}" in java  # the return value always owns "Result"
    assert "record Result2(int b) {}" in java


@pytest.mark.parametrize("language", ["java", "cpp"])
def test_reserved_field_names_are_rejected(language):
    with pytest.raises(ValueError, match="class"):
        generate_call_adapter(language, _sig("object{class:int}"), "f")


def test_unknown_language_is_rejected():
    with pytest.raises(ValueError):
        generate_call_adapter("ruby", _sig("int"), "f")  # type: ignore[arg-type]
