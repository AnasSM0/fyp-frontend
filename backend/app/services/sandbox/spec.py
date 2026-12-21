"""Execution spec: how a runnable coding question is tested.

The full spec lives server-side. ``public_view`` is the only thing that may reach
a browser: it never carries hidden tests, reference solutions or the SQL schema.

Test shapes:

* function test: ``{"name", "args": [...] | {...}, "expected" | "raises": true |
  "check": "<checker>", "unordered"?}``
* class test: ``{"name", "steps": [{"call": "constructor", "args"}, {"call":
  "<method>", "args", "expected"?, "unordered"?}, {"advance": <seconds>}, ...]}``,
  run in order on one fresh instance of ``class_name``; ``methods`` maps each
  method (and optionally ``"constructor"``) to ``{"params", "returns"}``.
* sql test: ``{"name", "expected_rows": [[col, ...], ...], "order_matters"?: bool,
  "seed_sql"?: "<statements run after schema_sql, for this test only>"}``.
* a ``callback<T>`` parameter takes ``{"$callback": "fails_then", "fail_times":
  N, "returns": X}``: a function that fails its first N calls, then returns X.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Literal, get_args

from app.services.sandbox.compare import CHECKER_PARAMS, CHECKERS

Language = Literal["python", "javascript", "typescript", "java", "cpp", "sql"]
LANGUAGES: frozenset[str] = frozenset(get_args(Language))
RUNNABLE_KINDS = {"function", "class", "sql"}

_SCALAR_TYPES = {"int", "float", "string", "bool", "tree"}


class SpecError(ValueError):
    """The execution spec is malformed; the message says what and where."""


@dataclass
class ExecutionSpec:
    kind: str
    function_name: str | None = None
    signature: dict[str, Any] | None = None
    languages: list[str] = field(default_factory=list)
    starter: dict[str, str] = field(default_factory=dict)
    examples: list[dict[str, Any]] = field(default_factory=list)
    hidden: list[dict[str, Any]] = field(default_factory=list)
    reference: dict[str, str] = field(default_factory=dict)
    schema_sql: str | None = None
    class_name: str | None = None
    methods: dict[str, dict[str, Any]] = field(default_factory=dict)


# ---- type grammar -------------------------------------------------------------
#   T := int | float | string | bool | tree | T? | list<T> | map<string,T>
#        | object{name:T,name:T}
#   a parameter may also be callback<T> (a function taking no arguments that
#   returns T); a method may return void.

_CALLBACK = re.compile(r"callback<(.*)>", re.DOTALL)
CALLBACK_KINDS = frozenset({"fails_then"})
MAX_CALLBACK_FAILS = 1000
MAX_STEPS = 10_000
_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]*")


def validate_type(type_str: str, *, param: bool = False, method_return: bool = False) -> None:
    """Raise SpecError unless ``type_str`` is in the type grammar.

    ``param`` also allows ``callback<T>`` as the whole type; ``method_return`` also
    allows ``void``.
    """
    if not isinstance(type_str, str):
        raise SpecError(f"type must be a string, got {type_str!r}")
    t = type_str.strip()
    if method_return and t == "void":
        return
    callback = _CALLBACK.fullmatch(t)
    if callback:
        if not param:
            raise SpecError(f"callback<T> is only allowed as a parameter type, not in {type_str!r}")
        t = callback.group(1).strip()
    _parse_type(t, type_str)


def is_callback_type(type_str: str) -> bool:
    return isinstance(type_str, str) and bool(_CALLBACK.fullmatch(type_str.strip()))


def _split_top_level(text: str, sep: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    start = 0
    for i, ch in enumerate(text):
        if ch in "<{":
            depth += 1
        elif ch in ">}":
            depth -= 1
        elif ch == sep and depth == 0:
            parts.append(text[start:i])
            start = i + 1
    parts.append(text[start:])
    return parts


def _parse_type(t: str, whole: str) -> None:
    if t.endswith("?"):
        return _parse_type(t[:-1].strip(), whole)
    if t in _SCALAR_TYPES:
        return
    if t.startswith("callback<"):
        raise SpecError(f"callback<T> must be a whole parameter type, not nested, in {whole!r}")
    if t.startswith("list<") and t.endswith(">"):
        return _parse_type(t[5:-1].strip(), whole)
    if t.startswith("map<") and t.endswith(">"):
        parts = _split_top_level(t[4:-1], ",")
        if len(parts) != 2 or parts[0].strip() != "string":
            raise SpecError(f"map keys must be string in type {whole!r}")
        return _parse_type(parts[1].strip(), whole)
    if t.startswith("object{") and t.endswith("}"):
        body = t[7:-1].strip()
        if not body:
            raise SpecError(f"object type has no fields in {whole!r}")
        for item in _split_top_level(body, ","):
            name, sep, sub = item.partition(":")
            if not sep or not re.fullmatch(r"[A-Za-z_]\w*", name.strip()):
                raise SpecError(f"bad object field {item.strip()!r} in type {whole!r}")
            _parse_type(sub.strip(), whole)
        return
    raise SpecError(f"unknown type {t!r} in {whole!r}")


# ---- spec parsing -------------------------------------------------------------


def _require_list_of_dicts(data: dict, key: str) -> list[dict[str, Any]]:
    value = data.get(key, [])
    if not isinstance(value, list) or not all(isinstance(v, dict) for v in value):
        raise SpecError(f"{key} must be a list of objects")
    return value


def _require_code_map(data: dict, key: str, languages: list[str]) -> dict[str, str]:
    value = data.get(key, {})
    if not isinstance(value, dict):
        raise SpecError(f"{key} must map language to code")
    for lang, code in value.items():
        if not isinstance(lang, str) or lang not in LANGUAGES:
            raise SpecError(f"{key} has unknown language {lang!r}")
        if lang not in languages:
            raise SpecError(f"{key} has language {lang!r} not listed in languages")
        if not isinstance(code, str):
            raise SpecError(f"{key}[{lang}] must be a string")
    return value


def _validate_params(params: Any, where: str) -> list[dict[str, Any]]:
    if not isinstance(params, list):
        raise SpecError(f"{where}.params must be a list")
    seen: set[str] = set()
    for p in params:
        if not isinstance(p, dict) or not isinstance(p.get("name"), str) or "type" not in p:
            raise SpecError(f"each {where} param needs a name and a type")
        if p["name"] in seen:
            raise SpecError(f"duplicate param name {p['name']!r} in {where}")
        seen.add(p["name"])
        validate_type(p["type"], param=True)
    return params


def _validate_signature(sig: Any) -> dict[str, Any]:
    if not isinstance(sig, dict):
        raise SpecError("signature must be an object with params and returns")
    _validate_params(sig.get("params"), "signature")
    if "returns" not in sig:
        raise SpecError("signature.returns is required")
    validate_type(sig["returns"])
    return sig


def _validate_methods(methods: Any) -> dict[str, dict[str, Any]]:
    """``{"constructor"?: {"params"}, "<method>": {"params", "returns"}}``."""
    if not isinstance(methods, dict) or not methods:
        raise SpecError("class questions need methods: an object mapping method name to {params, returns}")
    for name, method in methods.items():
        where = f"methods.{name}"
        if not isinstance(name, str) or not _NAME.fullmatch(name):
            raise SpecError(f"method name {name!r} must be a plain identifier (letters, digits, _)")
        if not isinstance(method, dict):
            raise SpecError(f"{where} must be an object with params and returns")
        _validate_params(method.get("params", []), where)
        if name == "constructor":
            if "returns" in method:
                raise SpecError("methods.constructor takes params only, no returns")
            continue
        if "returns" not in method:
            raise SpecError(f"{where}.returns is required (use \"void\" for none)")
        validate_type(method["returns"], method_return=True)
    if set(methods) == {"constructor"}:
        raise SpecError("class questions need at least one method besides the constructor")
    return methods


def _contains_callback(value: Any) -> bool:
    if isinstance(value, dict):
        return "$callback" in value or any(_contains_callback(v) for v in value.values())
    if isinstance(value, list):
        return any(_contains_callback(v) for v in value)
    return False


def _validate_callback(value: Any, where: str) -> None:
    if not isinstance(value, dict) or set(value) != {"$callback", "fail_times", "returns"}:
        raise SpecError(f'{where}: a callback<T> argument must be {{"$callback", "fail_times", "returns"}}')
    if value["$callback"] not in CALLBACK_KINDS:
        raise SpecError(f"{where}: unknown callback {value['$callback']!r}; known: {sorted(CALLBACK_KINDS)}")
    fails = value["fail_times"]
    if type(fails) is not int or not 0 <= fails <= MAX_CALLBACK_FAILS:
        raise SpecError(f"{where}: fail_times must be an int from 0 to {MAX_CALLBACK_FAILS}")
    if _contains_callback(value["returns"]):
        raise SpecError(f"{where}: a callback cannot return a callback")


def _check_args(params: list[dict[str, Any]], args: Any, where: str) -> None:
    """Args are a list (by position) or an object (by name); callbacks only where
    the parameter is ``callback<T>``."""
    if isinstance(args, list):
        if len(args) != len(params):
            raise SpecError(f"{where}: expected {len(params)} args, got {len(args)}")
        pairs = list(zip(params, args))
    elif isinstance(args, dict):
        unknown = set(args) - {p["name"] for p in params}
        if unknown:
            raise SpecError(f"{where}: unknown args {sorted(unknown)}")
        pairs = [(p, args.get(p["name"])) for p in params]
    else:
        raise SpecError(f"{where}: args must be a list or an object")
    for param, value in pairs:
        if is_callback_type(param["type"]):
            _validate_callback(value, f"{where}, arg {param['name']!r}")
        elif _contains_callback(value):
            raise SpecError(f"{where}, arg {param['name']!r}: $callback is only allowed for a callback<T> param")


def _validate_function_test(spec: "ExecutionSpec", test: dict[str, Any]) -> None:
    where = f"test {test.get('name')!r}"
    if "steps" in test:
        raise SpecError(f"{where}: steps are for class questions; function tests have args")
    _check_args((spec.signature or {}).get("params", []), test.get("args", []), where)
    check = test.get("check")
    if check is None:
        return
    if not isinstance(check, str) or check not in CHECKERS:
        raise SpecError(f"{where}: unknown checker {check!r}; known: {sorted(CHECKERS)}")
    for clash in ("expected", "raises", "unordered"):
        if clash in test:
            raise SpecError(f"{where}: a checker test has no {clash!r} (the checker decides)")
    names = {p["name"] for p in (spec.signature or {}).get("params", [])}
    missing = CHECKER_PARAMS.get(check, frozenset()) - names
    if missing:
        raise SpecError(f"{where}: checker {check!r} reads params {sorted(missing)}, which the signature lacks")


_STEP_CALL_KEYS = frozenset({"call", "args", "expected", "unordered"})


def _validate_class_test(spec: "ExecutionSpec", test: dict[str, Any]) -> None:
    where = f"test {test.get('name')!r}"
    for key in ("args", "expected", "raises", "check", "unordered"):
        if key in test:
            raise SpecError(f"{where}: class tests use steps, not {key!r}")
    steps = test.get("steps")
    if not isinstance(steps, list) or not steps or not all(isinstance(s, dict) for s in steps):
        raise SpecError(f"{where}: steps must be a non-empty list of objects")
    if len(steps) > MAX_STEPS:
        raise SpecError(f"{where}: at most {MAX_STEPS} steps")
    for k, step in enumerate(steps):
        at = f"{where}, step {k}"
        if "advance" in step:
            seconds = step["advance"]
            if set(step) != {"advance"}:
                raise SpecError(f"{at}: an advance step has only 'advance'")
            if k == 0:
                raise SpecError(f"{at}: the first step must be the constructor")
            if type(seconds) not in (int, float) or not math.isfinite(seconds) or seconds < 0:
                raise SpecError(f"{at}: advance must be a finite number of seconds >= 0")
            continue
        unknown = set(step) - _STEP_CALL_KEYS
        if unknown:
            raise SpecError(f"{at}: unknown keys {sorted(unknown)} (steps have call, args, expected, unordered)")
        call = step.get("call")
        if (k == 0) != (call == "constructor"):
            raise SpecError(f"{at}: the constructor must be the first step, and only the first")
        if call != "constructor" and (not isinstance(call, str) or call not in spec.methods):
            raise SpecError(f"{at}: unknown method {call!r}")
        method = spec.methods.get(call, {})
        if call == "constructor" or method.get("returns", "").strip() == "void":
            if "expected" in step or "unordered" in step:
                raise SpecError(f"{at}: {call} returns nothing, so the step has no expected value")
        _check_args(method.get("params", []), step.get("args", []), at)


_SQL_TEST_KEYS = frozenset({"name", "expected_rows", "order_matters", "seed_sql"})


def _validate_sql_test(test: dict[str, Any]) -> None:
    where = f"test {test.get('name')!r}"
    unknown = set(test) - _SQL_TEST_KEYS
    if unknown:
        raise SpecError(f"{where}: unknown keys {sorted(unknown)} (sql tests have {sorted(_SQL_TEST_KEYS)})")
    rows = test.get("expected_rows")
    if not isinstance(rows, list) or not all(isinstance(row, list) for row in rows):
        raise SpecError(f"{where}: expected_rows must be a list of rows, each a list of column values")
    if not isinstance(test.get("order_matters", False), bool):
        raise SpecError(f"{where}: order_matters must be true or false")
    seed = test.get("seed_sql")
    if seed is not None and (not isinstance(seed, str) or not seed.strip()):
        raise SpecError(f"{where}: seed_sql must be a non-empty string")


def _require_unique_test_names(tests: list[dict[str, Any]]) -> None:
    """Every example and hidden test needs its own non-empty name (results report by name)."""
    seen: set[str] = set()
    for position, test in enumerate(tests):
        name = test.get("name")
        if not isinstance(name, str) or not name.strip():
            raise SpecError(f"test #{position + 1} needs a non-empty string name, got {name!r}")
        if name in seen:
            raise SpecError(f"duplicate test name {name!r} across examples and hidden tests")
        seen.add(name)


def parse_execution_spec(data: dict) -> ExecutionSpec:
    if not isinstance(data, dict):
        raise SpecError("execution spec must be an object")
    kind = data.get("kind")
    if not isinstance(kind, str) or kind not in RUNNABLE_KINDS:
        raise SpecError(f"kind must be one of {sorted(RUNNABLE_KINDS)}, got {kind!r}")

    languages = data.get("languages")
    if not isinstance(languages, list) or not languages:
        raise SpecError("languages must be a non-empty list")
    for lang in languages:
        if not isinstance(lang, str) or lang not in LANGUAGES:
            raise SpecError(f"unknown language {lang!r}")

    spec = ExecutionSpec(
        kind=kind,
        languages=list(languages),
        starter=_require_code_map(data, "starter", languages),
        examples=_require_list_of_dicts(data, "examples"),
        hidden=_require_list_of_dicts(data, "hidden"),
        reference=_require_code_map(data, "reference", languages),
    )
    _require_unique_test_names(spec.examples + spec.hidden)

    if kind == "sql":
        if languages != ["sql"]:
            raise SpecError("sql questions must have languages ['sql']")
        schema = data.get("schema_sql")
        if not isinstance(schema, str) or not schema.strip():
            raise SpecError("sql questions need schema_sql")
        spec.schema_sql = schema
        reference = spec.reference.get("sql")
        if not isinstance(reference, str) or not reference.strip():
            raise SpecError("sql questions need reference.sql, the model query")
        for test in spec.examples + spec.hidden:
            _validate_sql_test(test)
    else:
        if "sql" in languages:
            raise SpecError("only sql questions may use language 'sql'")
        if kind == "function":
            name = data.get("function_name")
            if not isinstance(name, str) or not name:
                raise SpecError("function questions need function_name")
            spec.function_name = name
            spec.signature = _validate_signature(data.get("signature"))
            for test in spec.examples + spec.hidden:
                _validate_function_test(spec, test)
        else:
            class_name = data.get("class_name")
            if not isinstance(class_name, str) or not _NAME.fullmatch(class_name):
                raise SpecError("class questions need class_name, a plain identifier")
            spec.class_name = class_name
            spec.methods = _validate_methods(data.get("methods"))
            for test in spec.examples + spec.hidden:
                _validate_class_test(spec, test)
    return spec


def public_view(spec: ExecutionSpec) -> dict[str, Any]:
    """What the candidate's browser may see: no hidden tests, no reference."""
    return {
        "kind": spec.kind,
        "languages": list(spec.languages),
        "function_name": spec.function_name,
        "class_name": spec.class_name,
        "starter_by_language": dict(spec.starter),
        "examples": [dict(e) for e in spec.examples],
    }
