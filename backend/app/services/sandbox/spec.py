"""Execution spec: how a runnable coding question is tested.

The full spec lives server-side. ``public_view`` is the only thing that may reach
a browser: it never carries hidden tests, reference solutions or the SQL schema.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Literal, get_args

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
    methods: list[dict[str, Any]] = field(default_factory=list)


# ---- type grammar -------------------------------------------------------------
#   T := int | float | string | bool | tree | T? | list<T> | map<string,T>
#        | object{name:T,name:T}


def validate_type(type_str: str) -> None:
    """Raise SpecError unless ``type_str`` is in the type grammar."""
    if not isinstance(type_str, str):
        raise SpecError(f"type must be a string, got {type_str!r}")
    _parse_type(type_str.strip(), type_str)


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


def _validate_signature(sig: Any) -> dict[str, Any]:
    if not isinstance(sig, dict):
        raise SpecError("signature must be an object with params and returns")
    params = sig.get("params")
    if not isinstance(params, list):
        raise SpecError("signature.params must be a list")
    for p in params:
        if not isinstance(p, dict) or not isinstance(p.get("name"), str) or "type" not in p:
            raise SpecError("each signature param needs a name and a type")
        validate_type(p["type"])
    if "returns" not in sig:
        raise SpecError("signature.returns is required")
    validate_type(sig["returns"])
    return sig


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
        class_name=data.get("class_name"),
        methods=_require_list_of_dicts(data, "methods"),
    )
    _require_unique_test_names(spec.examples + spec.hidden)

    if kind == "sql":
        if languages != ["sql"]:
            raise SpecError("sql questions must have languages ['sql']")
        schema = data.get("schema_sql")
        if not isinstance(schema, str) or not schema.strip():
            raise SpecError("sql questions need schema_sql")
        spec.schema_sql = schema
    else:
        if "sql" in languages:
            raise SpecError("only sql questions may use language 'sql'")
        if kind == "function":
            name = data.get("function_name")
            if not isinstance(name, str) or not name:
                raise SpecError("function questions need function_name")
            spec.function_name = name
            spec.signature = _validate_signature(data.get("signature"))
        else:
            if not isinstance(spec.class_name, str) or not spec.class_name:
                raise SpecError("class questions need class_name")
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
