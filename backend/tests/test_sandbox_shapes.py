"""Class tests, fake-clock steps, callbacks and checkers without Docker: spec
validation, what reaches the container, and judging untrusted step results."""
import copy
import json

import pytest

from app.services.sandbox import compare, docker_runner, executor
from app.services.sandbox.docker_runner import ContainerResult
from app.services.sandbox.executor import container_payload, generate_call_adapter, generate_class_adapter, run_tests
from app.services.sandbox.spec import SpecError, parse_execution_spec, public_view

LRU = {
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
                {"call": "put", "args": {"key": 2, "value": 2}},
                {"call": "get", "args": [1], "expected": 1},
                {"advance": 1.5},
                {"call": "put", "args": [3, 3]},
                {"call": "get", "args": {"key": 2}, "expected": -1},
            ],
        }
    ],
    "hidden": [
        {
            "name": "capacity one",
            "steps": [
                {"call": "constructor", "args": [1]},
                {"call": "put", "args": [1, 10]},
                {"call": "get", "args": [1], "expected": 10},
            ],
        }
    ],
}

RETRY = {
    "kind": "function",
    "function_name": "retry",
    "signature": {
        "params": [{"name": "fn", "type": "callback<int>"}, {"name": "attempts", "type": "int"}],
        "returns": "int",
    },
    "languages": ["python", "java"],
    "examples": [
        {"name": "third try", "args": [{"$callback": "fails_then", "fail_times": 2, "returns": 7}, 3], "expected": 7}
    ],
}

TWO_SUM = {
    "kind": "function",
    "function_name": "two_sum",
    "signature": {
        "params": [{"name": "nums", "type": "list<int>"}, {"name": "target", "type": "int"}],
        "returns": "list<int>",
    },
    "languages": ["python"],
    "examples": [
        {"name": "pair", "args": {"nums": [3, 3, 4], "target": 6}, "check": "valid_two_sum"},
        {"name": "positional", "args": [[1, 5, 2, 4], 6], "check": "valid_two_sum"},
    ],
}


def _with(base: dict, **changes) -> dict:
    data = copy.deepcopy(base)
    data.update(changes)
    return data


def _lru_test(*steps) -> dict:
    return _with(LRU, examples=[{"name": "t", "steps": list(steps)}], hidden=[])


CTOR = {"call": "constructor", "args": [2]}

# ---- spec validation ----------------------------------------------------------------


def test_class_spec_parses_and_hides_hidden_steps():
    spec = parse_execution_spec(LRU)
    assert spec.kind == "class"
    assert spec.class_name == "LRUCache"
    assert set(spec.methods) == {"constructor", "get", "put"}
    view = public_view(spec)
    assert "hidden" not in view
    assert "capacity one" not in json.dumps(view)
    assert view["examples"][0]["steps"][3]["expected"] == 1  # examples are visible by design


def test_callback_and_checker_specs_parse():
    assert parse_execution_spec(RETRY).signature["params"][0]["type"] == "callback<int>"
    assert parse_execution_spec(TWO_SUM).examples[0]["check"] == "valid_two_sum"


@pytest.mark.parametrize(
    "changes,needle",
    [
        ({"class_name": None}, "class_name"),
        ({"class_name": "LRU Cache"}, "class_name"),
        ({"methods": []}, "methods"),
        ({"methods": {}}, "methods"),
        ({"methods": {"constructor": {"params": []}}}, "besides the constructor"),
        ({"methods": {"get": {"params": []}}}, "returns is required"),
        ({"methods": {"get": {"params": [], "returns": "int"}, "constructor": {"params": [], "returns": "int"}}}, "params only"),
        ({"methods": {"get-it": {"params": [], "returns": "int"}}}, "identifier"),
        ({"methods": {"get": {"params": [], "returns": "callback<int>"}}}, "parameter type"),
        ({"methods": {"get": {"params": [{"name": "k", "type": "int"}, {"name": "k", "type": "int"}], "returns": "int"}}}, "duplicate"),
    ],
    ids=["no-class-name", "bad-class-name", "methods-list", "methods-empty", "ctor-only", "no-returns",
         "ctor-returns", "bad-method-name", "callback-return", "duplicate-param"],
)
def test_bad_class_specs_are_rejected(changes, needle):
    with pytest.raises(SpecError, match=needle):
        parse_execution_spec(_with(LRU, examples=[], hidden=[], **changes))


@pytest.mark.parametrize(
    "steps,needle",
    [
        ([], "non-empty"),
        ([{"call": "put", "args": [1, 1]}], "constructor must be the first"),
        ([CTOR, CTOR], "constructor must be the first"),
        ([{"advance": 1}], "first step must be the constructor"),
        ([CTOR, {"call": "remove", "args": [1]}], "unknown method"),
        ([CTOR, {"call": "put", "args": [1, 1], "expected": None}], "returns nothing"),
        ([{"call": "constructor", "args": [2], "expected": 1}], "returns nothing"),
        ([CTOR, {"call": "get", "args": [1], "raises": True}], "unknown keys"),
        ([CTOR, {"call": "get", "args": [1, 2]}], "expected 1 args"),
        ([CTOR, {"call": "get", "args": {"id": 1}}], "unknown args"),
        ([CTOR, {"call": "get", "args": "1"}], "list or an object"),
        ([CTOR, {"advance": -1}], "advance"),
        ([CTOR, {"advance": float("nan")}], "advance"),
        ([CTOR, {"advance": True}], "advance"),
        ([CTOR, {"advance": "1"}], "advance"),
        ([CTOR, {"advance": 1, "call": "get"}], "only 'advance'"),
        ([CTOR, "get"], "list of objects"),
    ],
    ids=["empty", "no-ctor", "two-ctors", "advance-first", "unknown-method", "void-expected", "ctor-expected",
         "step-raises", "arity", "unknown-named-arg", "string-args", "negative-advance", "nan-advance",
         "bool-advance", "string-advance", "advance-extra-keys", "step-not-object"],
)
def test_bad_steps_are_rejected(steps, needle):
    with pytest.raises(SpecError, match=needle):
        parse_execution_spec(_lru_test(*steps) if steps else _with(LRU, examples=[{"name": "t", "steps": []}], hidden=[]))


@pytest.mark.parametrize("key", ["args", "expected", "raises", "check"])
def test_class_tests_use_steps_only(key):
    test = {"name": "t", "steps": [CTOR], key: [1]}
    with pytest.raises(SpecError, match=key):
        parse_execution_spec(_with(LRU, examples=[test], hidden=[]))


def test_function_tests_cannot_have_steps():
    data = _with(TWO_SUM, examples=[{"name": "t", "steps": [CTOR], "args": [[1], 1], "expected": 1}])
    with pytest.raises(SpecError, match="steps"):
        parse_execution_spec(data)


def _retry_with(arg) -> dict:
    return _with(RETRY, examples=[{"name": "t", "args": [arg, 3], "expected": 7}])


@pytest.mark.parametrize(
    "arg,needle",
    [
        ({"$callback": "fails_then", "fail_times": 2}, "must be"),
        ({"$callback": "fails_then", "fail_times": 2, "returns": 7, "extra": 1}, "must be"),
        ({"$callback": "always_fails", "fail_times": 2, "returns": 7}, "unknown callback"),
        ({"$callback": "fails_then", "fail_times": True, "returns": 7}, "fail_times"),
        ({"$callback": "fails_then", "fail_times": -1, "returns": 7}, "fail_times"),
        ({"$callback": "fails_then", "fail_times": 10**6, "returns": 7}, "fail_times"),
        ({"$callback": "fails_then", "fail_times": 1, "returns": {"$callback": "fails_then"}}, "cannot return a callback"),
        (7, "must be"),
    ],
    ids=["no-returns", "extra-key", "unknown-kind", "bool-fails", "negative-fails", "huge-fails", "nested", "plain-value"],
)
def test_bad_callbacks_are_rejected(arg, needle):
    with pytest.raises(SpecError, match=needle):
        parse_execution_spec(_retry_with(arg))


def test_callback_only_where_the_type_says():
    data = _with(RETRY, examples=[{"name": "t", "args": [{"$callback": "fails_then", "fail_times": 0, "returns": 1},
                                                         {"$callback": "fails_then", "fail_times": 0, "returns": 1}],
                                   "expected": 1}])
    with pytest.raises(SpecError, match="only allowed for a callback"):
        parse_execution_spec(data)


@pytest.mark.parametrize("type_str", ["list<callback<int>>", "callback<int>?", "callback<callback<int>>"])
def test_callback_type_must_be_a_whole_param_type(type_str):
    data = _with(RETRY, signature={"params": [{"name": "fn", "type": type_str}], "returns": "int"}, examples=[])
    with pytest.raises(SpecError, match="callback"):
        parse_execution_spec(data)


def test_void_is_for_methods_only():
    with pytest.raises(SpecError, match="void"):
        parse_execution_spec(_with(TWO_SUM, signature={"params": [], "returns": "void"}, examples=[]))


@pytest.mark.parametrize(
    "test,needle",
    [
        ({"name": "t", "args": [[1, 2], 3], "check": "valid_three_sum"}, "unknown checker"),
        ({"name": "t", "args": [[1, 2], 3], "check": ["valid_two_sum"]}, "unknown checker"),
        ({"name": "t", "args": [[1, 2], 3], "check": "valid_two_sum", "expected": [0, 1]}, "expected"),
        ({"name": "t", "args": [[1, 2], 3], "check": "valid_two_sum", "raises": True}, "raises"),
    ],
    ids=["unknown", "unhashable", "with-expected", "with-raises"],
)
def test_bad_checker_tests_are_rejected(test, needle):
    with pytest.raises(SpecError, match=needle):
        parse_execution_spec(_with(TWO_SUM, examples=[test]))


def test_checker_needs_the_params_it_reads():
    data = _with(
        TWO_SUM,
        signature={"params": [{"name": "numbers", "type": "list<int>"}, {"name": "target", "type": "int"}], "returns": "list<int>"},
        examples=[{"name": "t", "args": [[1, 2], 3], "check": "valid_two_sum"}],
    )
    with pytest.raises(SpecError, match="nums"):
        parse_execution_spec(data)


# ---- what reaches the container -----------------------------------------------------


def test_class_payload_strips_expected_values():
    spec = parse_execution_spec(LRU)
    tests = spec.examples + spec.hidden
    payload = container_payload(spec, tests)
    assert payload["kind"] == "class"
    assert payload["class_name"] == "LRUCache"
    assert payload["void_methods"] == ["put"]
    assert payload["tests"][0] == {
        "index": 0,
        "name": "evicts least recently used",
        "steps": [
            {"call": "constructor", "args": [2]},
            {"call": "put", "args": [1, 1]},
            {"call": "put", "args": [2, 2]},
            {"call": "get", "args": [1]},
            {"advance": 1.5},
            {"call": "put", "args": [3, 3]},
            {"call": "get", "args": [2]},
        ],
    }
    text = json.dumps(payload)
    assert "expected" not in text and "unordered" not in text


def test_function_payload_keeps_callbacks_and_drops_checks():
    retry = parse_execution_spec(RETRY)
    payload = container_payload(retry, retry.examples)
    assert payload["kind"] == "function"
    assert payload["tests"][0]["args"][0] == {"$callback": "fails_then", "fail_times": 2, "returns": 7}
    two_sum = parse_execution_spec(TWO_SUM)
    assert "check" not in json.dumps(container_payload(two_sum, two_sum.examples))


# ---- judging untrusted step results ---------------------------------------------------


def _fake_run(stdout: str):
    def run_container(language, files, command, *, timeout_s):
        return ContainerResult(exit_code=0, stdout=stdout, stderr="", timed_out=False, duration_ms=5)

    return run_container


def _result(**payload) -> str:
    return "@@RESULT@@ " + json.dumps({"index": 0, "name": "t", "stdout": "", **payload})


LRU_STEPS = [
    CTOR,
    {"call": "put", "args": [1, 1]},
    {"call": "get", "args": [1], "expected": 1},
    {"advance": 0.5},
    {"call": "get", "args": [2], "expected": -1},
]


def _judge_lru(monkeypatch, line: str, steps=None):
    spec = parse_execution_spec(_lru_test(*(steps or LRU_STEPS)))
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(line + "\n"))
    return run_tests(spec, "python", "x", spec.examples)


def test_class_test_passes_when_every_expected_step_matches(monkeypatch):
    result = _judge_lru(monkeypatch, _result(ok=True, value=[None, None, 1, None, -1]))
    assert result.status == "passed", result
    assert result.test_results[0].passed


def test_values_of_steps_without_expected_are_ignored(monkeypatch):
    result = _judge_lru(monkeypatch, _result(ok=True, value=[{"x": 1}, "junk", 1, [], -1]))
    assert result.status == "passed", result


def test_class_test_fails_on_first_mismatch_and_names_the_step(monkeypatch):
    result = _judge_lru(monkeypatch, _result(ok=True, value=[None, None, 1, None, 5]))
    judged = result.test_results[0]
    assert result.status == "failed"
    assert not judged.passed
    assert "step 4" in judged.error and "get" in judged.error
    assert judged.expected_output == "-1" and judged.actual_output == "5"


def test_exception_at_a_step_fails_after_comparing_earlier_steps(monkeypatch):
    line = _result(ok=False, step=4, value=[None, None, 1, None], error="step 4 (get): KeyError: 2")
    judged = _judge_lru(monkeypatch, line).test_results[0]
    assert not judged.passed
    assert judged.error == "step 4 (get): KeyError: 2"

    line = _result(ok=False, step=4, value=[None, None, 9, None], error="step 4 (get): KeyError: 2")
    judged = _judge_lru(monkeypatch, line).test_results[0]
    assert not judged.passed
    assert "step 2" in judged.error  # the earlier wrong answer is what the candidate sees first


def test_step_comparison_uses_float_tolerance_and_unordered(monkeypatch):
    spec = parse_execution_spec(_with(
        LRU,
        methods={**LRU["methods"], "keys": {"params": [], "returns": "list<int>"}, "ratio": {"params": [], "returns": "float"}},
        examples=[{"name": "t", "steps": [CTOR, {"call": "keys", "args": [], "expected": [1, 2], "unordered": True},
                                          {"call": "ratio", "args": [], "expected": 0.3}]}],
        hidden=[],
    ))
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(_result(ok=True, value=[None, [2, 1], 0.1 + 0.2]) + "\n"))
    assert run_tests(spec, "python", "x", spec.examples).status == "passed"


HOSTILE_STEP_RESULTS = [
    {"ok": True, "value": None},
    {"ok": True, "value": {"0": None}},
    {"ok": True, "value": "[null,null,1,null,-1]"},
    {"ok": True, "value": [None, None, 1, None]},
    {"ok": True, "value": [None, None, 1, None, -1, 7]},
    {"ok": True},
    {"ok": "yes", "value": [None, None, 1, None, -1]},
    {"ok": False, "value": [None, None, 1, None, -1, 1, 1], "error": "x"},
    {"ok": False, "value": 7, "error": {"nested": [1]}},
    {"ok": False},
    {"ok": True, "value": [None, None, [[[[]]]], None, -1]},
    {"ok": True, "value": [None, None, 1, None, {"a": [1, {"b": None}]}]},
]


@pytest.mark.parametrize("payload", HOSTILE_STEP_RESULTS, ids=range(len(HOSTILE_STEP_RESULTS)))
def test_malformed_step_results_fail_the_test_without_crashing(monkeypatch, payload):
    result = _judge_lru(monkeypatch, _result(**payload))
    assert result.status in ("failed", "error"), result
    assert result.passed_count == 0
    assert isinstance(result.test_results[0].error, str)


def test_step_comparison_that_blows_up_fails_the_test(monkeypatch):
    def boom(*args, **kwargs):
        raise RecursionError("deep")

    monkeypatch.setattr(executor, "values_equal", boom)
    result = _judge_lru(monkeypatch, _result(ok=True, value=[None, None, 1, None, -1]))
    assert result.status == "failed"
    assert "could not compare" in result.test_results[0].error


# ---- checkers -----------------------------------------------------------------------


def _judge_two_sum(monkeypatch, first, second):
    spec = parse_execution_spec(TWO_SUM)
    stdout = "\n".join([
        "@@RESULT@@ " + json.dumps({"index": 0, "name": "pair", "ok": True, "value": first, "stdout": ""}),
        "@@RESULT@@ " + json.dumps({"index": 1, "name": "positional", "ok": True, "value": second, "stdout": ""}),
    ])
    monkeypatch.setattr(docker_runner, "run_container", _fake_run(stdout + "\n"))
    return run_tests(spec, "python", "x", spec.examples)


@pytest.mark.parametrize("first,second", [([0, 1], [0, 1]), ([1, 0], [1, 0]), ([0, 1], [2, 3]), ([1, 0], [3, 2])])
def test_checker_accepts_any_valid_answer(monkeypatch, first, second):
    result = _judge_two_sum(monkeypatch, first, second)
    assert result.status == "passed", result
    assert "valid_two_sum" in result.test_results[0].expected_output


@pytest.mark.parametrize("first,second", [([0, 2], [0, 1]), ([0, 0], [1, 1]), ("01", None), ({"i": 0}, [9, 9])])
def test_checker_rejects_wrong_answers(monkeypatch, first, second):
    result = _judge_two_sum(monkeypatch, first, second)
    assert result.status == "failed", result
    assert not result.test_results[0].passed


def test_checker_that_raises_fails_the_test(monkeypatch):
    def broken(args, actual):
        raise KeyError("nums")

    monkeypatch.setitem(compare.CHECKERS, "valid_two_sum", broken)
    result = _judge_two_sum(monkeypatch, [0, 1], [0, 1])
    assert result.status == "failed"
    assert "could not check" in result.test_results[0].error


# ---- Java and C++ adapters for classes and callbacks --------------------------------


def test_java_class_adapter_constructs_and_dispatches():
    spec = parse_execution_spec(LRU)
    src = generate_class_adapter("java", spec.class_name, spec.methods)
    assert "private static LRUCache instance;" in src
    assert "instance = new LRUCache(a0);" in src
    assert 'case "get": {' in src and "return target.get(a0);" in src
    assert "target.put(a0, a1);\n                return null;" in src


def test_cpp_class_adapter_constructs_and_dispatches():
    spec = parse_execution_spec(LRU)
    src = generate_class_adapter("cpp", spec.class_name, spec.methods)
    assert "hirdup_instance = std::make_unique<LRUCache>(a0);" in src
    assert 'if (method == "get") {' in src and "hirdup::encode(out, target.get(a0));" in src
    assert "target.put(a0, a1);\n        out.set_null();" in src
    assert "void hirdup_call(" in src  # harness.o links against both entry points


def test_class_adapter_without_constructor_params():
    methods = {"size": {"params": [], "returns": "int"}}
    assert "instance = new Counter();" in generate_class_adapter("java", "Counter", methods)
    assert "std::make_unique<Counter>();" in generate_class_adapter("cpp", "Counter", methods)


def test_method_object_types_get_their_own_record_names():
    methods = {"stats": {"params": [{"name": "opts", "type": "object{deep:bool}"}], "returns": "object{hits:int}"}}
    java = generate_class_adapter("java", "Cache", methods)
    assert "record StatsResult(long hits) {}" in java
    assert "record Opts(boolean deep) {}" in java


@pytest.mark.parametrize("language", ["java", "cpp"])
@pytest.mark.parametrize("class_name", ["Harness", "Clock", "CallbackFailure", "HirdupCall", "class", "String"])
def test_reserved_class_names_are_refused(language, class_name):
    with pytest.raises(ValueError, match=class_name):
        generate_class_adapter(language, class_name, {"size": {"params": [], "returns": "int"}})


@pytest.mark.parametrize("language,method", [("java", "wait"), ("java", "toString"), ("cpp", "delete"), ("cpp", "main")])
def test_reserved_method_names_are_refused(language, method):
    with pytest.raises(ValueError, match=method):
        generate_class_adapter(language, "Cache", {method: {"params": [], "returns": "int"}})


def test_callback_params_map_to_native_function_types():
    sig = RETRY["signature"]
    java = generate_call_adapter("java", sig, "retry")
    cpp = generate_call_adapter("cpp", sig, "retry")
    assert "java.util.function.Supplier<Long> a0 = " in java
    assert "Harness.failsThen(v, d" in java
    assert "std::function<long()> a0 = " in cpp
    assert "hirdup::fails_then(v.callback_fail_times(), hirdup_d" in cpp


def test_callback_of_list_maps_to_boxed_types():
    sig = {"params": [{"name": "fn", "type": "callback<list<int>>"}], "returns": "int"}
    assert "java.util.function.Supplier<List<Long>> a0 = " in generate_call_adapter("java", sig, "f")
    assert "std::function<std::vector<long>()> a0 = " in generate_call_adapter("cpp", sig, "f")
