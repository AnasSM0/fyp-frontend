import json
import urllib.error
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.models.ai_usage import AIUsageEvent
from app.models.assessment import AssessmentSession
from app.models.evaluation import EvaluationReport
from app.services import ai_usage_service
from app.services.ai_usage_service import booth_ai_budget_reached, local_midnight_utc
from app.services.interviewer_chain import (
    FollowUpContext,
    FollowUpDecision,
    LangChainFollowUpDecider,
    decide_follow_up,
)
from app.services.question_bank_seed import seed_question_bank
from tests.test_booth import finish_session, quick, start_quick_guest
from tests.test_deepseek_provider import COMPACT_BATCH_JSON, FakeResponse, batch_payload, provider

BUDGET_WARNING = "AI budget for today reached; graded by the offline stub."


class UsageResponse(FakeResponse):
    def read(self):
        return json.dumps(
            {
                "choices": [{"message": {"content": COMPACT_BATCH_JSON}}],
                "usage": {"prompt_tokens": 1200, "completion_tokens": 300},
            }
        ).encode("utf-8")


@pytest.fixture()
def booth_on(monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_mode", True, raising=False)


@pytest.fixture()
def usage_db(db_session, monkeypatch):
    """Point usage recording at the test engine, like a separate connection would."""
    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False)
    monkeypatch.setattr(ai_usage_service, "usage_session_factory", factory)
    return db_session


def rows(db):
    db.expire_all()
    return list(db.scalars(select(AIUsageEvent)).all())


def add_rows(db, count, *, success=True, created_at=None, prompt_tokens=None, completion_tokens=None):
    for _ in range(count):
        row = AIUsageEvent(
            purpose="batch_evaluation",
            provider="deepseek",
            model="deepseek-chat",
            success=success,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
        if created_at is not None:
            row.created_at = created_at
        db.add(row)
    db.commit()


class FakeLangChainDecider(LangChainFollowUpDecider):
    name = "fake-langchain"

    def __init__(self, fail=False):
        self.model = "deepseek-chat"
        self.fail = fail
        self.calls = 0

    def decide(self, context):
        self.calls += 1
        if self.fail:
            raise RuntimeError("boom")
        return FollowUpDecision(ask=True, question_text="Why?", reason="probe")


CONTEXT = FollowUpContext(
    question_text="Explain closures.",
    question_type="text",
    expected_concepts=["scope", "lexical environment"],
    answer_text="They capture things.",
)


def test_deepseek_success_records_tokens(usage_db, booth_on, monkeypatch):
    monkeypatch.setattr("urllib.request.urlopen", lambda *_a, **_k: UsageResponse())

    provider().evaluate_assessment_batch(batch_payload())

    [row] = rows(usage_db)
    assert (row.provider, row.model, row.success) == ("deepseek", "deepseek-chat", True)
    assert (row.prompt_tokens, row.completion_tokens) == (1200, 300)
    assert row.purpose == "batch_evaluation"


def test_no_recording_when_booth_off(usage_db, monkeypatch):
    monkeypatch.setattr("urllib.request.urlopen", lambda *_a, **_k: UsageResponse())

    provider().evaluate_assessment_batch(batch_payload())

    assert rows(usage_db) == []


def test_recording_never_raises_or_touches_caller_session(db_session, booth_on, monkeypatch):
    def broken():
        raise RuntimeError("db down")

    monkeypatch.setattr(ai_usage_service, "usage_session_factory", broken)
    ai_usage_service.record_ai_usage(purpose="batch_evaluation", provider="deepseek", model="m", success=True)


def test_stub_and_embedding_calls_are_not_recorded(usage_db, booth_on):
    ai_usage_service.record_ai_usage(purpose="batch_evaluation", provider="stub", model="s", success=True)
    ai_usage_service.record_ai_usage(purpose="embedding", provider="deepseek", model="e", success=True)
    ai_usage_service.record_ai_usage(purpose="embedding_query", provider="deepseek", model="e", success=True)
    assert rows(usage_db) == []


def test_follow_up_decider_call_is_recorded(usage_db, booth_on):
    decider = FakeLangChainDecider()

    assert decide_follow_up(decider, CONTEXT) is not None

    [row] = rows(usage_db)
    assert row.purpose == "follow_up_decision"
    assert row.success is True
    assert row.prompt_tokens is None and row.completion_tokens is None


def test_failed_follow_up_call_is_recorded_as_failure(usage_db, booth_on):
    assert decide_follow_up(FakeLangChainDecider(fail=True), CONTEXT) is None

    [row] = rows(usage_db)
    assert (row.purpose, row.success) == ("follow_up_decision", False)


def test_cap_reached_switches_follow_up_to_heuristic(usage_db, booth_on, monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_ai_daily_call_cap", 3)
    add_rows(usage_db, 3)
    decider = FakeLangChainDecider()

    decision = decide_follow_up(decider, CONTEXT)

    assert decider.calls == 0
    assert decision is not None  # the heuristic asks about a short answer
    assert len(rows(usage_db)) == 3  # heuristic is free: nothing recorded


def test_yesterday_rows_do_not_count(usage_db, booth_on, monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_ai_daily_call_cap", 3)
    add_rows(usage_db, 3, created_at=local_midnight_utc() - timedelta(hours=1))
    assert booth_ai_budget_reached() is False
    add_rows(usage_db, 3)
    assert booth_ai_budget_reached() is True


def test_failed_calls_do_not_count_toward_cap(usage_db, booth_on, monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_ai_daily_call_cap", 2)
    add_rows(usage_db, 5, success=False)
    assert booth_ai_budget_reached() is False


def test_budget_never_reached_when_booth_off(usage_db, monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_ai_daily_call_cap", 1)
    add_rows(usage_db, 5)
    assert booth_ai_budget_reached() is False


# --- report generation -------------------------------------------------------


@pytest.fixture()
def real_grading(monkeypatch):
    """Real settings and factory (no stub patching), DeepSeek configured and required."""
    settings = get_settings()
    monkeypatch.setattr(settings, "deepseek_api_key", "test-key")
    monkeypatch.setattr(settings, "default_ai_provider", "deepseek")
    monkeypatch.setattr(settings, "ai_required_for_evaluation", True)
    monkeypatch.setattr(settings, "allow_stub_evaluation", False)
    return settings


def finished_quick_session(client, db_session):
    headers = start_quick_guest(client, db_session)
    detail = client.post("/assessments/sessions", json={"length": "short"}, headers=headers).json()
    session_id = detail["session"]["id"]
    finish_session(client, headers, session_id, detail["current_question"])
    return session_id


def stored_report(db_session, session_id):
    db_session.expire_all()
    return db_session.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session_id))


def test_cap_reached_grades_with_labelled_stub(client, usage_db, booth_on, real_grading, monkeypatch):
    from app.services.assessment_service import generate_report_for_session_job

    monkeypatch.setattr(real_grading, "booth_ai_daily_call_cap", 3)
    http_calls = []
    monkeypatch.setattr("urllib.request.urlopen", lambda *_a, **_k: http_calls.append(1))
    session_id = finished_quick_session(client, usage_db)
    add_rows(usage_db, 3)

    assert generate_report_for_session_job(usage_db, session_id) is not None

    report = stored_report(usage_db, session_id)
    assert usage_db.get(AssessmentSession, session_id).status == "report_ready"
    metadata = report.report_json["provider_metadata"]
    assert metadata["actual_provider"] == "stub"
    assert any("AI budget for today reached" in warning for warning in metadata["warnings"])
    assert BUDGET_WARNING in metadata["warnings"]
    assert http_calls == []


def test_provider_failure_at_booth_falls_back_to_stub(client, usage_db, booth_on, real_grading, monkeypatch):
    from app.services.assessment_service import generate_report_for_session_job

    def refuse(*_a, **_k):
        raise urllib.error.URLError("no network")

    monkeypatch.setattr("urllib.request.urlopen", refuse)
    session_id = finished_quick_session(client, usage_db)

    assert generate_report_for_session_job(usage_db, session_id) is not None

    report = stored_report(usage_db, session_id)
    assert usage_db.get(AssessmentSession, session_id).status == "report_ready"
    metadata = report.report_json["provider_metadata"]
    assert metadata["actual_provider"] == "stub"
    assert metadata["requested_provider"] == "deepseek"
    assert metadata["fallback_used"] is True
    assert any("DEEPSEEK" in warning for warning in metadata["warnings"])
    failed = rows(usage_db)
    assert failed and all(row.success is False for row in failed)


def test_off_booth_still_refuses_stub(client, usage_db, booth_on, real_grading, monkeypatch):
    from app.services.assessment_service import generate_report_for_session_job

    def refuse(*_a, **_k):
        raise urllib.error.URLError("no network")

    monkeypatch.setattr("urllib.request.urlopen", refuse)
    session_id = finished_quick_session(client, usage_db)
    monkeypatch.setattr(real_grading, "booth_mode", False)

    generate_report_for_session_job(usage_db, session_id)

    usage_db.expire_all()
    assert usage_db.get(AssessmentSession, session_id).status == "report_failed"
    assert stored_report(usage_db, session_id) is None
    assert rows(usage_db) == []


# --- usage endpoint ----------------------------------------------------------


def test_usage_endpoint(client, usage_db, booth_on, monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_ai_daily_call_cap", 5)
    add_rows(usage_db, 1, prompt_tokens=1_000_000, completion_tokens=0)
    add_rows(usage_db, 1, success=False)
    add_rows(usage_db, 1, created_at=local_midnight_utc() - timedelta(hours=1), prompt_tokens=7)

    response = client.get("/booth/usage")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["date"] == datetime.now().astimezone().date().isoformat()
    assert body["calls"] == 1
    assert body["failed_calls"] == 1
    assert body["prompt_tokens"] == 1_000_000
    assert body["completion_tokens"] == 0
    assert body["estimated_cost_usd"] == 0.28
    assert body["cap"] == 5
    assert body["cap_reached"] is False


def test_usage_endpoint_cost_includes_completion_tokens(client, usage_db, booth_on):
    add_rows(usage_db, 1, prompt_tokens=0, completion_tokens=1_000_000)
    assert client.get("/booth/usage").json()["estimated_cost_usd"] == 0.42


def test_usage_endpoint_404_when_booth_off(client):
    assert client.get("/booth/usage").status_code == 404


# --- Task 9: honest offline markers ---------------------------------------------


def test_graded_offline_flag(client, db_session, booth_on):
    from tests.test_booth import SEARCH, guest_recruiter_headers, published_guest_candidate

    visit = "visit-offline01"
    profile = published_guest_candidate(client, db_session, visit, score=70, name="Offa")
    headers = guest_recruiter_headers(client, visit)
    leaderboard_url = "/api/v1/recruiter/leaderboard"

    def flags():
        item = next(i for i in client.get(SEARCH, headers=headers).json()["items"] if i["candidate_id"] == profile.id)
        entry = next(
            e for e in client.get(leaderboard_url, headers=headers).json()["items"] if e["candidate_id"] == profile.id
        )
        detail = client.get(f"/api/v1/recruiter/candidates/{profile.id}", headers=headers).json()
        return item["graded_offline"], entry["graded_offline"], detail["graded_offline"]

    report = db_session.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == profile.id))
    assert flags() == (True, True, True)
    detail = client.get(f"/api/v1/recruiter/candidates/{profile.id}", headers=headers).json()
    assert detail["latest_report"]["provider_metadata"]["actual_provider"] == "stub"

    report.report_json = {**report.report_json, "provider_metadata": {"actual_provider": "deepseek"}}
    db_session.commit()
    assert flags() == (False, False, False)

    # Old reports with no provider information are not marked offline.
    report.report_json = {"question_wise_scores": []}
    db_session.commit()
    assert flags() == (False, False, False)


def test_report_graded_offline_keys_on_provider_not_warning_text():
    from app.services.recruiter_marketplace_service import report_graded_offline

    class R:
        def __init__(self, report_json):
            self.report_json = report_json

    assert report_graded_offline(R({"provider_metadata": {"actual_provider": "stub"}})) is True
    assert report_graded_offline(R({"provider": "stub"})) is True
    assert report_graded_offline(R({"provider_metadata": {"actual_provider": "deepseek", "warnings": [BUDGET_WARNING]}})) is False
    assert report_graded_offline(R({})) is False
    assert report_graded_offline(R(None)) is False


def test_top_level_stub_provider_gets_a_provider_summary():
    from app.services.recruiter_marketplace_service import report_graded_offline, report_provider_summary

    class R:
        report_json = {"provider": "stub"}

    summary = report_provider_summary(R())
    assert report_graded_offline(R()) is True
    assert summary is not None and summary.actual_provider == "stub"
    assert summary.offline_reason == "no_connection"


def test_recruiter_profile_never_exposes_raw_provider_warnings(client, db_session, booth_on):
    from tests.test_booth import guest_recruiter_headers, published_guest_candidate

    visit = "visit-leak0001"
    profile = published_guest_candidate(client, db_session, visit, score=70, name="Leak")
    headers = guest_recruiter_headers(client, visit)
    report = db_session.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == profile.id))
    leaky = 'DeepSeek request failed for model x: HTTP 500 https://api.example.com/v1 {"error":"secret"}'
    report.report_json = {
        **report.report_json,
        "provider_metadata": {
            "actual_provider": "stub",
            "fallback_used": True,
            "warnings": [leaky, "Deterministic stub fallback used after real AI provider failure."],
        },
    }
    db_session.commit()
    response = client.get(f"/api/v1/recruiter/candidates/{profile.id}", headers=headers)
    body = response.text
    assert "api.example.com" not in body and "secret" not in body and "warnings" not in body
    assert response.json()["latest_report"]["provider_metadata"] == {
        "actual_provider": "stub",
        "fallback_used": True,
        "offline_reason": "no_connection",
    }

    for warning, reason in ((BUDGET_WARNING, "budget"), ("Stub provider explicitly requested.", "requested")):
        report.report_json = {
            **report.report_json,
            "provider_metadata": {"actual_provider": "stub", "warnings": [warning]},
        }
        db_session.commit()
        got = client.get(f"/api/v1/recruiter/candidates/{profile.id}", headers=headers).json()
        assert got["latest_report"]["provider_metadata"]["offline_reason"] == reason

    report.report_json = {**report.report_json, "provider_metadata": {"actual_provider": "deepseek", "warnings": [leaky]}}
    db_session.commit()
    got = client.get(f"/api/v1/recruiter/candidates/{profile.id}", headers=headers).json()
    assert got["latest_report"]["provider_metadata"]["offline_reason"] is None
