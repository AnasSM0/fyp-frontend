"""Result comparison for code and SQL tests."""
from __future__ import annotations

import math
from collections import Counter
from typing import Any, Callable


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def values_equal(actual: Any, expected: Any, *, unordered: bool = False, tol: float = 1e-6) -> bool:
    """Deep equality: floats within ``tol``, maps ignore key order, lists ordered
    unless ``unordered`` (which applies to the top-level list only)."""
    if isinstance(actual, int) and isinstance(expected, int) and not isinstance(actual, bool) and not isinstance(expected, bool):
        return actual == expected
    if _is_number(actual) and _is_number(expected):
        if isinstance(actual, float) and math.isnan(actual):
            return isinstance(expected, float) and math.isnan(expected)
        return math.isclose(actual, expected, rel_tol=tol, abs_tol=tol)
    if isinstance(actual, bool) or isinstance(expected, bool):
        return isinstance(actual, bool) and isinstance(expected, bool) and actual == expected
    if isinstance(actual, dict) and isinstance(expected, dict):
        return actual.keys() == expected.keys() and all(
            values_equal(actual[k], expected[k], tol=tol) for k in actual
        )
    if isinstance(actual, (list, tuple)) and isinstance(expected, (list, tuple)):
        if len(actual) != len(expected):
            return False
        if not unordered:
            return all(values_equal(a, e, tol=tol) for a, e in zip(actual, expected))
        remaining = list(expected)
        for a in actual:
            for i, e in enumerate(remaining):
                if values_equal(a, e, tol=tol):
                    del remaining[i]
                    break
            else:
                return False
        return True
    return actual == expected


# ---- checkers: several answers are correct, so test properties not one value ----
# ``args`` is the test's named-argument dict.


def _valid_two_sum(args: dict, actual: Any) -> bool:
    nums, target = args["nums"], args["target"]
    if not isinstance(actual, (list, tuple)) or len(actual) != 2:
        return False
    i, j = actual
    if not all(isinstance(x, int) and not isinstance(x, bool) for x in (i, j)):
        return False
    return i != j and 0 <= i < len(nums) and 0 <= j < len(nums) and nums[i] + nums[j] == target


def _valid_topological_order(args: dict, actual: Any) -> bool:
    edges = args["edges"]
    if "nodes" in args:
        nodes = list(args["nodes"])
    elif "n" in args:
        nodes = list(range(args["n"]))
    else:
        nodes = sorted({x for e in edges for x in e})
    if not isinstance(actual, (list, tuple)):
        return False
    try:
        if Counter(actual) != Counter(nodes):
            return False
    except TypeError:  # unhashable candidate output
        return False
    position = {node: i for i, node in enumerate(actual)}
    return all(u in position and v in position and position[u] < position[v] for u, v in edges)


def _same_multiset(args: dict, actual: Any) -> bool:
    """actual holds the same elements as ``args["items"]``, in any order."""
    if not isinstance(actual, (list, tuple)):
        return False
    return values_equal(list(actual), list(args["items"]), unordered=True)


CHECKERS: dict[str, Callable[[dict, Any], bool]] = {
    "valid_two_sum": _valid_two_sum,
    "valid_topological_order": _valid_topological_order,
    "same_multiset": _same_multiset,
}

# The named args each checker reads; a spec using a checker must have these params.
CHECKER_PARAMS: dict[str, frozenset[str]] = {
    "valid_two_sum": frozenset({"nums", "target"}),
    "valid_topological_order": frozenset({"edges"}),
    "same_multiset": frozenset({"items"}),
}


def rows_equal(actual_rows: list, expected_rows: list, *, order_matters: bool) -> bool:
    """SQL result rows; ordered only when ``order_matters``."""
    return values_equal(list(actual_rows), list(expected_rows), unordered=not order_matters)
