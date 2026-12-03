"""Phase 5: global and domain leaderboards with dynamic recalculation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.evaluation import EvaluationReport
from app.models.profile import CandidateProfile
from tests.test_marketplace import auth_header, create_candidate_profile, create_report, signup


def _candidate(client: TestClient, db: Session, email: str, role: str, score: float, ai: float | None = None, published: bool = True, visible: bool = True, created_offset: int = 0):
    user = signup(client, email, "candidate")
    profile = create_candidate_profile(client, user["access_token"], target_role=role, profile_visibility=visible)
    report = create_report(db, profile["id"], published=published, verified_score=score)
    row = db.get(EvaluationReport, report.id if hasattr(report, "id") else report["id"])
    row.ai_test_score = ai if ai is not None else score
    row.created_at = datetime.now(timezone.utc) - timedelta(minutes=created_offset)
    db.commit()
    return user, profile, row


def _board(client: TestClient, token: str, **params) -> dict:
    response = client.get("/api/v1/recruiter/leaderboard", params=params, headers=auth_header(token))
    assert response.status_code == 200, response.text
    return response.json()


def test_global_and_domain_ranking_with_deterministic_ties(client: TestClient, db_session: Session) -> None:
    _candidate(client, db_session, "lb-fe@example.com", "Frontend Engineer", 80, ai=70)
    _candidate(client, db_session, "lb-be-1@example.com", "Backend Developer", 90)
    _candidate(client, db_session, "lb-be-2@example.com", "Backend Developer", 80, ai=75, created_offset=5)
    _candidate(client, db_session, "lb-be-3@example.com", "Backend Developer", 80, ai=75, created_offset=1)
    _candidate(client, db_session, "lb-hidden@example.com", "Backend Developer", 99, visible=False)
    _candidate(client, db_session, "lb-draft@example.com", "Backend Developer", 98, published=False)
    recruiter = signup(client, "lb-recruiter@example.com", "recruiter")["access_token"]

    board = _board(client, recruiter)
    names = [item["candidate_id"] for item in board["items"]]
    scores = [(item["verified_score"], item["ai_test_score"]) for item in board["items"]]
    assert board["total"] == 4  # hidden and unpublished excluded
    assert [item["rank"] for item in board["items"]] == [1, 2, 3, 4]
    assert scores == [(90, 90), (80, 75), (80, 75), (80, 70)]
    # equal score and AI score: the earlier report (reached the score first) ranks higher
    first_tie, second_tie = board["items"][1], board["items"][2]
    assert db_session.get(EvaluationReport, _report_id(db_session, first_tie["candidate_id"])).created_at < db_session.get(
        EvaluationReport, _report_id(db_session, second_tie["candidate_id"])
    ).created_at
    assert len(set(names)) == 4

    backend = _board(client, recruiter, domain="backend")
    assert backend["domain_label"] == "Backend" and backend["total"] == 3
    assert all(item["domain"] == "backend" for item in backend["items"])
    frontend = _board(client, recruiter, domain="frontend")
    assert frontend["total"] == 1


def _report_id(db: Session, candidate_id: str) -> str:
    from sqlalchemy import select

    return db.scalar(select(EvaluationReport.id).where(EvaluationReport.candidate_id == candidate_id))


def test_pagination(client: TestClient, db_session: Session) -> None:
    for index in range(5):
        _candidate(client, db_session, f"lb-page-{index}@example.com", "Backend Developer", 60 + index)
    recruiter = signup(client, "lb-page-recruiter@example.com", "recruiter")["access_token"]
    page_two = _board(client, recruiter, page=2, page_size=2)
    assert [item["rank"] for item in page_two["items"]] == [3, 4]
    assert page_two["total"] == 5


def test_rank_moves_when_scores_change_and_candidate_sees_it(client: TestClient, db_session: Session) -> None:
    user, profile, report = _candidate(client, db_session, "lb-mover@example.com", "Backend Developer", 70)
    _candidate(client, db_session, "lb-leader@example.com", "Backend Developer", 85)
    rank = client.get("/api/v1/candidate/rank", headers=auth_header(user["access_token"])).json()
    assert rank["published"] and rank["global_rank"] == 2 and rank["domain_label"] == "Backend"

    report.verified_score = 95  # e.g. a retake or a GPA re-score
    db_session.commit()
    rank = client.get("/api/v1/candidate/rank", headers=auth_header(user["access_token"])).json()
    assert rank["global_rank"] == 1 and rank["domain_rank"] == 1 and rank["percentile"] == 100.0

    db_session.get(CandidateProfile, profile["id"]).profile_visibility = False
    db_session.commit()
    rank = client.get("/api/v1/candidate/rank", headers=auth_header(user["access_token"])).json()
    assert rank["published"] is False


def test_leaderboard_is_recruiter_only(client: TestClient) -> None:
    candidate = signup(client, "lb-role@example.com", "candidate")["access_token"]
    assert client.get("/api/v1/recruiter/leaderboard", headers=auth_header(candidate)).status_code == 403
