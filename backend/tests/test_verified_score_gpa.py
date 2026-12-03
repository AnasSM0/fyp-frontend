"""Verified Score v2: 70% AI assessment + 30% GPA, GPA required (decisions of 3 Dec 2026)."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.evaluation import EvaluationReport
from app.services.scoring_service import SCORE_VERSION
from tests.test_evaluations import (
    FallbackAIProvider,
    auth_header,
    create_candidate_profile,
    eval_settings,
    make_completed_session,
    signup,
)
from app.services.question_bank_seed import seed_question_bank


def test_assessment_cannot_start_without_gpa(client: TestClient, db_session: Session) -> None:
    seed_question_bank(db_session)
    candidate = signup(client, "no-gpa@example.com", "candidate")
    create_candidate_profile(client, candidate["access_token"], gpa=None, gpa_scale=None)

    response = client.post("/assessments/sessions", json={}, headers=auth_header(candidate["access_token"]))

    assert response.status_code == 409
    assert "GPA" in response.json()["detail"]


def test_assessment_cannot_start_without_gpa_scale(client: TestClient, db_session: Session) -> None:
    seed_question_bank(db_session)
    candidate = signup(client, "no-scale@example.com", "candidate")
    create_candidate_profile(client, candidate["access_token"], gpa_scale=None)

    response = client.post("/assessments/sessions", json={}, headers=auth_header(candidate["access_token"]))

    assert response.status_code == 409


def test_profile_rejects_gpa_above_scale_or_unknown_scale(client: TestClient) -> None:
    candidate = signup(client, "bad-gpa@example.com", "candidate")
    headers = auth_header(candidate["access_token"])

    above = client.put("/profiles/candidate/me", json={"gpa": 4.5, "gpa_scale": 4.0}, headers=headers)
    unknown = client.put("/profiles/candidate/me", json={"gpa": 3.0, "gpa_scale": 7.0}, headers=headers)

    assert above.status_code == 422
    assert unknown.status_code == 422


def _generate_report(client: TestClient, db_session: Session, monkeypatch, email: str) -> tuple[dict, dict]:
    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr(
        "app.services.evaluation_service.build_ai_provider",
        lambda _: FallbackAIProvider(None),
    )
    candidate, session_id = make_completed_session(client, db_session, email)
    headers = auth_header(candidate["access_token"])
    report = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=headers)
    assert report.status_code == 200
    return headers, report.json()


def test_report_uses_70_30_formula_and_records_version(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    _, report = _generate_report(client, db_session, monkeypatch, "formula@example.com")
    stored = db_session.get(EvaluationReport, report["id"])

    expected = round(0.70 * stored.ai_test_score + 0.30 * stored.academic_score - stored.report_json["integrity_penalty"])
    assert stored.academic_score == 92  # 3.7 / 4.0
    assert stored.verified_score == max(0, min(100, expected))
    assert stored.report_json["score_version"] == SCORE_VERSION
    assert stored.report_json["academic_score_source"] == "gpa_4_scale"


def test_gpa_change_rescores_existing_reports(client: TestClient, db_session: Session, monkeypatch) -> None:
    headers, report = _generate_report(client, db_session, monkeypatch, "rescore@example.com")
    before = db_session.get(EvaluationReport, report["id"]).verified_score

    updated = client.put("/profiles/candidate/me", json={"gpa": 2.0, "gpa_scale": 4.0}, headers=headers)

    assert updated.status_code == 200
    db_session.expire_all()
    after = db_session.get(EvaluationReport, report["id"])
    assert after.academic_score == 50
    assert after.verified_score < before


def test_report_generation_refused_when_gpa_removed(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr(
        "app.services.evaluation_service.build_ai_provider",
        lambda _: FallbackAIProvider(None),
    )
    candidate, session_id = make_completed_session(client, db_session, "gpa-removed@example.com")
    headers = auth_header(candidate["access_token"])
    client.put("/profiles/candidate/me", json={"gpa": None}, headers=headers)

    response = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=headers)

    assert response.status_code == 422
    assert "GPA" in response.json()["detail"]
