"""An untouched starter earns no hidden-test credit (convention: starters fail every test).

The submit (and the report-time retry) treats code that is the question's starter
for that language, give or take whitespace and line endings, like no code: every
test failed, nothing run. And no starter's entry point is a bare throw in a spec
whose tests expect an error, where it would pass those tests if it ever ran.
"""
from __future__ import annotations

import re

import pytest

from app.core.config import get_settings
from app.services import code_execution_service
from app.services.code_execution_service import run_hidden_tests
from app.services.question_bank_seed import load_execution_specs, load_rag_execution_specs
from app.services.sandbox.spec import parse_execution_spec

ALL_SPECS = {**load_execution_specs(), **load_rag_execution_specs()}
STARTERS = [
    (qid, language)
    for qid, data in sorted(ALL_SPECS.items())
    for language in parse_execution_spec(data).languages
    if parse_execution_spec(data).starter.get(language)
]


def _never_run(*_args, **_kwargs):
    raise AssertionError("an unchanged starter must not be run")


@pytest.fixture()
def docker_backend(monkeypatch):
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    monkeypatch.setattr("app.services.sandbox.executor.run_tests", _never_run)


def test_every_spec_offers_a_starter_per_language():
    assert len(STARTERS) >= 5 * 40
    for qid, data in ALL_SPECS.items():
        spec = parse_execution_spec(data)
        assert set(spec.languages) <= set(spec.starter), qid


@pytest.mark.parametrize(("qid", "language"), STARTERS)
def test_unchanged_starter_fails_every_test_without_running(docker_backend, qid, language):
    spec = parse_execution_spec(ALL_SPECS[qid])
    starter = spec.starter[language]
    total = len(spec.examples) + len(spec.hidden)
    for variant in (starter, starter.strip(), starter.replace("\n", "\r\n"), "\n\n" + starter + "  \n\n", starter.replace("\n", "  \n")):
        record = run_hidden_tests(spec, language, variant)
        assert record["status"] == "failed", (qid, language)
        assert record["passed"] == 0 and record["total"] == total
        assert record["tests"] == [{"index": i, "passed": False} for i in range(total)]


def test_unchanged_starter_scores_zero_even_with_the_runner_off(monkeypatch):
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    qid, language = STARTERS[0]
    spec = parse_execution_spec(ALL_SPECS[qid])
    assert run_hidden_tests(spec, language, spec.starter[language])["status"] == "failed"


def test_edited_starter_is_run(docker_backend, monkeypatch):
    calls = []

    def fake(spec, language, code, tests):
        calls.append(code)
        return code_execution_service._offline_response(tests)

    monkeypatch.setattr("app.services.sandbox.executor.run_tests", fake)
    qid, language = STARTERS[0]
    spec = parse_execution_spec(ALL_SPECS[qid])
    edited = spec.starter[language] + "\n# my answer\n"
    run_hidden_tests(spec, language, edited)
    assert calls == [edited]


# ---- no bare-throw entry point where tests expect an error ----------------------------------

_COMMENT = re.compile(r"^\s*(#|//|/\*|\*)")


def _expects_an_error(data: dict) -> bool:
    tests = [*(data.get("examples") or []), *(data.get("hidden") or [])]
    return any(
        test.get("raises") or any(isinstance(step, dict) and step.get("raises") for step in test.get("steps") or [])
        for test in tests
    )


def _first_statement_after(code: str, name: str) -> str | None:
    """The first code line of the body of the definition of ``name`` (comments skipped)."""
    lines = code.splitlines()
    definition = re.compile(rf"\b{re.escape(name)}\s*\(")
    for index, line in enumerate(lines):
        if _COMMENT.match(line) or not definition.search(line):
            continue
        if not re.search(r"(\bdef\b|\bfunction\b|\)\s*(:\s*[^=]+)?\s*\{\s*$|\)\s*:\s*$|\)\s*\{)", line):
            continue  # a call, not the definition
        for body in lines[index + 1:]:
            if body.strip() and not _COMMENT.match(body):
                return body
        return None
    return None


ERROR_SPECS = sorted(qid for qid, data in ALL_SPECS.items() if _expects_an_error(data))


def test_some_specs_expect_errors():
    assert "backend-bearer-token-header-parser-beginner" in ERROR_SPECS


@pytest.mark.parametrize("qid", ERROR_SPECS)
def test_no_starter_entry_point_is_a_bare_throw_where_tests_expect_errors(qid):
    spec = parse_execution_spec(ALL_SPECS[qid])
    entry = spec.class_name if spec.kind == "class" else spec.function_name
    for language in spec.languages:
        first = _first_statement_after(spec.starter[language], entry)
        assert first is not None, (qid, language, "entry point not found")
        assert not re.match(r"\s*(throw|raise)\b", first), (qid, language, first.strip())
