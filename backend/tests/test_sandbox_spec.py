import pytest

from app.services.sandbox.compare import CHECKERS, rows_equal, values_equal
from app.services.sandbox.spec import SpecError, parse_execution_spec, public_view

PAGINATE = {
    "kind": "function",
    "function_name": "paginate",
    "signature": {
        "params": [
            {"name": "items", "type": "list<int>"},
            {"name": "page", "type": "int"},
            {"name": "size", "type": "int"},
        ],
        "returns": "list<int>",
    },
    "languages": ["python", "javascript"],
    "starter": {"python": "def paginate(items, page, size):\n    pass\n"},
    "examples": [{"name": "first", "args": {"items": [1, 2, 3], "page": 1, "size": 2}, "expected": [1, 2]}],
    "hidden": [{"name": "empty", "args": {"items": [], "page": 1, "size": 2}, "expected": []}],
    "reference": {"python": "def paginate(items, page, size):\n    return items[(page-1)*size:page*size]\n"},
}


def test_parse_function_spec_round_trip():
    spec = parse_execution_spec(PAGINATE)
    assert spec.kind == "function"
    assert spec.function_name == "paginate"
    assert spec.languages == ["python", "javascript"]
    assert len(spec.hidden) == 1
    view = public_view(spec)
    assert "hidden" not in view and "reference" not in view
    assert set(view) == {"kind", "languages", "function_name", "class_name", "starter_by_language", "examples"}
    assert view["starter_by_language"]["python"].startswith("def paginate")
    assert view["examples"][0]["expected"] == [1, 2]


def test_parse_rejects_unknown_type():
    bad = {**PAGINATE, "signature": {"params": [{"name": "x", "type": "list<widget>"}], "returns": "int"}}
    with pytest.raises(SpecError, match="widget"):
        parse_execution_spec(bad)


def test_parse_accepts_full_type_grammar():
    sig = {
        "params": [
            {"name": "a", "type": "map<string,list<int?>>"},
            {"name": "b", "type": "object{x:int,y:list<string>}"},
            {"name": "t", "type": "tree"},
        ],
        "returns": "float",
    }
    # Test args are checked against the signature, so drop PAGINATE's tests here.
    parse_execution_spec({**PAGINATE, "signature": sig, "examples": [], "hidden": []})


def test_parse_rejects_unknown_language_and_kind():
    with pytest.raises(SpecError, match="cobol"):
        parse_execution_spec({**PAGINATE, "languages": ["cobol"]})
    with pytest.raises(SpecError, match="kind"):
        parse_execution_spec({**PAGINATE, "kind": "essay"})


def test_parse_sql_spec():
    spec = parse_execution_spec({
        "kind": "sql",
        "languages": ["sql"],
        "schema_sql": "CREATE TABLE t(a int);",
        "starter": {"sql": "SELECT"},
        "examples": [{"name": "e", "expected_rows": [[1]], "order_matters": False}],
        "hidden": [],
        "reference": {"sql": "SELECT 1"},
    })
    assert spec.kind == "sql"
    assert "schema_sql" not in public_view(spec)


SQL = {
    "kind": "sql",
    "languages": ["sql"],
    "schema_sql": "CREATE TABLE t(a int);",
    "examples": [{"name": "e", "expected_rows": [[1]], "order_matters": False}],
    "hidden": [{"name": "h", "expected_rows": [], "seed_sql": "DELETE FROM t;"}],
    "reference": {"sql": "SELECT a FROM t"},
}


def test_parse_sql_tests_with_seed():
    spec = parse_execution_spec(SQL)
    assert spec.hidden[0]["seed_sql"] == "DELETE FROM t;"


@pytest.mark.parametrize(
    "test,match",
    [
        ({"name": "x"}, "expected_rows"),
        ({"name": "x", "expected_rows": [1, 2]}, "expected_rows"),
        ({"name": "x", "expected_rows": "[[1]]"}, "expected_rows"),
        ({"name": "x", "expected_rows": [[1]], "order_matters": "yes"}, "order_matters"),
        ({"name": "x", "expected_rows": [[1]], "seed_sql": ""}, "seed_sql"),
        ({"name": "x", "expected_rows": [[1]], "seed_sql": ["DELETE FROM t"]}, "seed_sql"),
        ({"name": "x", "expected_rows": [[1]], "args": []}, "args"),
        ({"name": "x", "expected_rows": [[1]], "expected": [[1]]}, "expected"),
    ],
)
def test_parse_rejects_bad_sql_tests(test, match):
    with pytest.raises(SpecError, match=match):
        parse_execution_spec({**SQL, "hidden": [test]})


def test_parse_sql_needs_a_reference_query():
    with pytest.raises(SpecError, match="reference"):
        parse_execution_spec({**SQL, "reference": {}})


def test_floats_within_tolerance():
    assert values_equal(0.1 + 0.2, 0.3)
    assert not values_equal(0.31, 0.3)


def test_maps_ignore_key_order():
    assert values_equal({"a": 1, "b": [1, 2]}, {"b": [1, 2], "a": 1})
    assert not values_equal({"a": 1}, {"a": 1, "b": 2})


def test_lists_ordered_unless_unordered():
    assert not values_equal([1, 2, 3], [3, 2, 1])
    assert values_equal([1, 2, 3], [3, 2, 1], unordered=True)
    assert not values_equal([1, 2, 2], [1, 1, 2], unordered=True)


def test_bool_is_not_int():
    assert not values_equal(True, 1)
    assert values_equal(None, None)


def test_checker_two_sum_accepts_any_valid_pair():
    args = {"nums": [3, 2, 4], "target": 6}
    check = CHECKERS["valid_two_sum"]
    assert check(args, [1, 2])
    assert check(args, [2, 1])
    assert not check(args, [0, 1])
    assert not check(args, [1, 1])


def test_checker_topological_order():
    args = {"n": 4, "edges": [[0, 1], [0, 2], [1, 3], [2, 3]]}
    check = CHECKERS["valid_topological_order"]
    assert check(args, [0, 1, 2, 3])
    assert check(args, [0, 2, 1, 3])
    assert not check(args, [1, 0, 2, 3])
    assert not check(args, [0, 1, 2])


def test_checker_same_multiset():
    check = CHECKERS["same_multiset"]
    assert check({"items": [1, 2, 2, 3]}, [3, 2, 1, 2])
    assert not check({"items": [1, 2, 2, 3]}, [1, 2, 3, 3])


def test_rows_equal_respects_order_flag():
    a = [[1, "x"], [2, "y"]]
    b = [[2, "y"], [1, "x"]]
    assert not rows_equal(a, b, order_matters=True)
    assert rows_equal(a, b, order_matters=False)
    assert not rows_equal(a, [[1, "x"]], order_matters=False)


def test_large_ints_compare_exactly():
    assert not values_equal(1_000_000, 1_000_001)
    assert values_equal(2**80, 2**80)
    assert not values_equal(2**80, 2**80 + 1)
    assert values_equal(1.0, 1)


def test_parse_rejects_unhashable_kind_and_language():
    with pytest.raises(SpecError):
        parse_execution_spec({**PAGINATE, "kind": []})
    with pytest.raises(SpecError):
        parse_execution_spec({**PAGINATE, "languages": [[]]})
    with pytest.raises(SpecError):
        parse_execution_spec({**PAGINATE, "starter": {"python": "x", "bad": 1}, "languages": ["python"]})


def test_topological_checker_never_raises_on_garbage():
    args = {"n": 3, "edges": [[0, 1], [1, 2]]}
    check = CHECKERS["valid_topological_order"]
    assert check(args, [[0], [1], [2]]) is False
    assert check(args, [{"a": 1}, 1, 2]) is False
    assert check(args, "012") is False
    assert check({"n": 2, "edges": [[0, 5]]}, [0, 1]) is False


@pytest.mark.parametrize(
    "examples,hidden,needle",
    [
        ([{"args": {}, "expected": 1}], [], "name"),
        ([{"name": "", "args": {}, "expected": 1}], [], "name"),
        ([{"name": 7, "args": {}, "expected": 1}], [], "name"),
        ([{"name": "a", "args": {}, "expected": 1}], [{"name": "a", "args": {}, "expected": 2}], "'a'"),
        ([{"name": "a", "args": {}, "expected": 1}, {"name": "a", "args": {}, "expected": 2}], [], "'a'"),
    ],
    ids=["missing", "empty", "not-a-string", "duplicate-across-hidden", "duplicate-in-examples"],
)
def test_parse_rejects_missing_or_duplicate_test_names(examples, hidden, needle):
    with pytest.raises(SpecError, match=needle):
        parse_execution_spec({**PAGINATE, "examples": examples, "hidden": hidden})
