"""A runnable answer with code but no finished hidden-test run (the process died
between the answer's commit and the hidden-tests commit) is retried at report time
like any "not run" answer, and the report says when its tests could not be run."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.assessment import AssessmentAnswer
from app.services import assessment_service
from tests.test_code_execution import FakeExecutor, use_executor
from tests.test_code_runner_api import (
    SCALE_CODE,
    SCALE_SPEC,
    _finish_and_generate,
    _use_stub_evaluation,
    candidate,
    submit,
)

PYTHON_ONLY_SPEC = {
    **SCALE_SPEC,
    "languages": ["python"],
    "starter": {"python": SCALE_SPEC["starter"]["python"]},
    "reference": {"python": SCALE_SPEC["reference"]["python"]},
}


class ProcessDied(RuntimeError):
    """Stands in for the API process dying while the hidden tests run."""


def _answer(db: Session, question) -> AssessmentAnswer:
    db.expire_all()
    return db.query(AssessmentAnswer).filter_by(assessment_question_id=question.id).one()


def test_answer_is_committed_with_a_not_run_record_before_its_tests_run(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")

    def dies(*_args, **_kwargs):
        raise ProcessDied()

    monkeypatch.setattr(assessment_service, "run_hidden_tests", dies)
    user, session, (question,) = candidate(client, db_session, "died-mid-submit@example.com", [SCALE_SPEC])
    with pytest.raises(ProcessDied):
        submit(client, user, session, question, SCALE_CODE, language="javascript")

    record = _answer(db_session, question).answer_metadata["hidden_tests"]
    assert record == {"status": "not_run", "passed": 0, "total": 4, "language": "javascript", "runtime_ms": 0, "tests": []}


def test_report_retries_an_answer_whose_submit_died_mid_run(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    real_run = assessment_service.run_hidden_tests

    def dies(*_args, **_kwargs):
        raise ProcessDied()

    monkeypatch.setattr(assessment_service, "run_hidden_tests", dies)
    user, session, (question,) = candidate(client, db_session, "died-then-report@example.com", [SCALE_SPEC])
    with pytest.raises(ProcessDied):
        submit(client, user, session, question, SCALE_CODE, language="javascript")
    monkeypatch.setattr(assessment_service, "run_hidden_tests", real_run)

    fake = use_executor(monkeypatch, FakeExecutor("passed"))
    report = _finish_and_generate(client, user, session)
    assert len(fake.calls) == 1 and fake.calls[0]["language"] == "javascript"
    row = report["report_json"]["question_wise_scores"][0]
    assert row["code_tests"]["status"] == "passed" and row["code_tests"]["passed"] == 4


def _drop_record(db: Session, question) -> None:
    answer = _answer(db, question)
    metadata = dict(answer.answer_metadata)
    metadata.pop("hidden_tests")
    answer.answer_metadata = metadata
    db.commit()


def test_report_runs_a_missing_record_when_the_question_has_one_language(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    use_executor(monkeypatch, FakeExecutor("failed", passing=1))
    user, session, (question,) = candidate(client, db_session, "missing-one-language@example.com", [PYTHON_ONLY_SPEC])
    assert submit(client, user, session, question, SCALE_CODE).status_code == 200
    _drop_record(db_session, question)

    fake = use_executor(monkeypatch, FakeExecutor("passed"))
    report = _finish_and_generate(client, user, session)
    assert len(fake.calls) == 1 and fake.calls[0]["language"] == "python"
    row = report["report_json"]["question_wise_scores"][0]
    assert row["code_tests"]["status"] == "passed" and row["tests_total"] == 4


def test_missing_record_with_an_unknown_language_is_reported_as_not_run(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    """Guessing the language of a multi-language question could turn correct code into a
    compile error: it is not run, and the report says so."""
    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    use_executor(monkeypatch, FakeExecutor("passed"))
    user, session, (question,) = candidate(client, db_session, "missing-many-languages@example.com", [SCALE_SPEC])
    assert submit(client, user, session, question, SCALE_CODE, language="python").status_code == 200
    _drop_record(db_session, question)

    fake = use_executor(monkeypatch, FakeExecutor("passed"))
    report = _finish_and_generate(client, user, session)
    assert fake.calls == []
    row = report["report_json"]["question_wise_scores"][0]
    assert row["code_tests"]["status"] == "not_run"
    assert row["code_tests"]["ai_only"] is True
    assert row["code_tests"]["note"] == "Tests could not be run"
    assert row["tests_total"] is None and row["score"] == row["ai_part"]
