"""Phase 7: bids with terms, candidate decisions, anonymity, notifications, reputation."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.evaluation import EvaluationReport
from app.services.evaluation_service import publish_report
from tests.test_marketplace import auth_header, create_candidate_profile, create_company_profile, create_report, signup
from tests.test_semantic_matching_v2 import _use_topic_provider

V1 = "/api/v1"


def _candidate(client: TestClient, db: Session, email: str, **profile) -> tuple[dict, dict]:
    user = signup(client, email, "candidate")
    created = create_candidate_profile(client, user["access_token"], **profile)
    create_report(db, created["id"], published=True, verified_score=82)
    return auth_header(user["access_token"]), created


def _recruiter(client: TestClient, email: str) -> dict:
    user = signup(client, email, "recruiter")
    create_company_profile(client, user["access_token"])
    return auth_header(user["access_token"])


def _bid(client: TestClient, recruiter: dict, candidate_id: str, **terms) -> dict:
    payload = {"candidate_id": candidate_id, "proposed_role": "Frontend Intern", "interview_mode": "online", **terms}
    response = client.post(f"{V1}/recruiter/invites", json=payload, headers=recruiter)
    assert response.status_code == 200, response.text
    return response.json()


def _requests(client: TestClient, candidate: dict) -> list[dict]:
    return client.get(f"{V1}/candidate/requests", headers=candidate).json()["items"]


def _unread(client: TestClient, headers: dict) -> list[dict]:
    return client.get(f"{V1}/notifications", params={"unread_only": True}, headers=headers).json()["items"]


def test_bid_terms_reach_the_candidate(client: TestClient, db_session: Session) -> None:
    candidate, profile = _candidate(client, db_session, "bid-terms@example.com")
    recruiter = _recruiter(client, "bid-terms-r@example.com")
    bad = client.post(
        f"{V1}/recruiter/invites",
        json={"candidate_id": profile["id"], "salary_min": 200000, "salary_max": 100000},
        headers=recruiter,
    )
    assert bad.status_code == 422

    bid = _bid(client, recruiter, profile["id"], salary_min=150000, salary_max=200000, currency="pkr", perks=["Remote Fridays", " ", "Laptop"], interview_window="Next week")
    assert bid["perks"] == ["Remote Fridays", "Laptop"] and bid["currency"] == "PKR"
    item = _requests(client, candidate)[0]
    assert item["salary_min"] == 150000 and item["salary_max"] == 200000
    assert item["salary_range"] == "PKR 150,000 - 200,000"
    assert item["interview_window"] == "Next week"
    assert item["company_reputation"]["bids_last_90_days"] == 1
    assert any(row["type"] == "bid_received" for row in _unread(client, candidate))


def test_accept_decline_withdraw_rules_and_notifications(client: TestClient, db_session: Session) -> None:
    candidate, profile = _candidate(client, db_session, "bid-rules@example.com")
    other_candidate, _ = _candidate(client, db_session, "bid-rules-other@example.com")
    recruiter = _recruiter(client, "bid-rules-r@example.com")
    bid = _bid(client, recruiter, profile["id"])

    assert client.post(f"{V1}/candidate/requests/{bid['id']}/respond", json={"status": "accepted"}, headers=other_candidate).status_code == 404
    accepted = client.post(
        f"{V1}/candidate/requests/{bid['id']}/respond",
        json={"status": "accepted", "response_message": "Happy to talk"},
        headers=candidate,
    )
    assert accepted.status_code == 200 and accepted.json()["status"] == "accepted"
    assert client.post(f"{V1}/candidate/requests/{bid['id']}/respond", json={"status": "declined"}, headers=candidate).status_code == 409
    assert client.post(f"{V1}/recruiter/invites/{bid['id']}/withdraw", headers=recruiter).status_code == 409
    recruiter_alerts = _unread(client, recruiter)
    assert any(row["type"] == "bid_accepted" and "Happy to talk" in row["body"] for row in recruiter_alerts)

    second = _bid(client, _recruiter(client, "bid-rules-r2@example.com"), profile["id"])
    second_recruiter = None
    del second_recruiter
    withdrawn = client.post(f"{V1}/recruiter/invites/{second['id']}/withdraw", headers=auth_header_for(client, "bid-rules-r2@example.com"))
    assert withdrawn.status_code == 200 and withdrawn.json()["status"] == "withdrawn"
    assert any(row["type"] == "bid_withdrawn" for row in _unread(client, candidate))


def auth_header_for(client: TestClient, email: str) -> dict:
    token = client.post("/auth/login", json={"email": email, "password": "password123"}).json()["access_token"]
    return auth_header(token)


def test_interview_confirmation_reputation_and_reviews(client: TestClient, db_session: Session) -> None:
    candidate, profile = _candidate(client, db_session, "rep@example.com")
    recruiter = _recruiter(client, "rep-r@example.com")
    bid = _bid(client, recruiter, profile["id"])
    assert client.post(f"{V1}/recruiter/invites/{bid['id']}/confirm-interview", headers=recruiter).status_code == 409
    assert client.post(f"{V1}/candidate/requests/{bid['id']}/review", json={"rating": 5}, headers=candidate).status_code == 409

    client.post(f"{V1}/candidate/requests/{bid['id']}/respond", json={"status": "accepted"}, headers=candidate)
    confirmed = client.post(f"{V1}/recruiter/invites/{bid['id']}/confirm-interview", headers=recruiter)
    assert confirmed.status_code == 200 and confirmed.json()["interview_confirmed_at"]
    assert any(row["type"] == "interview_confirmed" for row in _unread(client, candidate))

    assert client.post(f"{V1}/candidate/requests/{bid['id']}/review", json={"rating": 6}, headers=candidate).status_code == 422
    review = client.post(f"{V1}/candidate/requests/{bid['id']}/review", json={"rating": 4, "comment": "Fast and clear"}, headers=candidate)
    assert review.status_code == 201
    assert client.post(f"{V1}/candidate/requests/{bid['id']}/review", json={"rating": 5}, headers=candidate).status_code == 409

    reputation = client.get(f"{V1}/recruiter/reputation", headers=recruiter).json()
    assert reputation["accepted_bids"] == 1 and reputation["response_rate"] == 100.0
    assert reputation["average_rating"] == 4.0 and reputation["review_count"] == 1
    item = _requests(client, candidate)[0]
    assert item["can_review"] is False and item["my_review"]["rating"] == 4


def test_anonymous_profile_revealed_only_to_bidding_recruiter(client: TestClient, db_session: Session) -> None:
    candidate, profile = _candidate(client, db_session, "anon@example.com", full_name="Zara Hidden", anonymous_until_bid=True)
    recruiter_a = _recruiter(client, "anon-a@example.com")
    recruiter_b = _recruiter(client, "anon-b@example.com")

    def search(headers: dict, q: str) -> list[dict]:
        return client.get(f"{V1}/recruiter/candidates/search", params={"q": q}, headers=headers).json()["items"]

    assert search(recruiter_a, "Zara Hidden") == []  # not findable by real name
    listed = search(recruiter_a, "frontend react")
    assert listed and listed[0]["full_name"].startswith("Candidate #")
    detail = client.get(f"{V1}/recruiter/candidates/{profile['id']}", headers=recruiter_a).json()
    assert detail["identity_hidden"] is True and "Zara" not in (detail["latest_report"]["summary"] or "")

    _bid(client, recruiter_a, profile["id"])
    detail_a = client.get(f"{V1}/recruiter/candidates/{profile['id']}", headers=recruiter_a).json()
    detail_b = client.get(f"{V1}/recruiter/candidates/{profile['id']}", headers=recruiter_b).json()
    assert detail_a["full_name"] == "Zara Hidden" and detail_a["identity_hidden"] is False
    assert detail_b["full_name"].startswith("Candidate #") and detail_b["identity_hidden"] is True
    board_b = client.get(f"{V1}/recruiter/leaderboard", headers=recruiter_b).json()["items"]
    assert all(item["full_name"] != "Zara Hidden" for item in board_b)
    assert search(recruiter_b, "Zara Hidden") == []


def test_anonymous_name_scrubbed_from_ai_text_and_transcript(client: TestClient, db_session: Session) -> None:
    from app.models.assessment import AssessmentAnswer, AssessmentQuestion, QuestionBank

    _, profile = _candidate(client, db_session, "anon-text@example.com", full_name="Zara Hidden", anonymous_until_bid=True)
    recruiter = _recruiter(client, "anon-text-r@example.com")
    report = db_session.query(EvaluationReport).filter_by(candidate_id=profile["id"]).one()
    db_session.add(QuestionBank(
        id="anon-text-q", role="frontend", category="frontend", difficulty="intermediate",
        question_type="text", question_text="Explain hooks.",
    ))
    question = AssessmentQuestion(
        session_id=report.session_id, question_bank_id="anon-text-q", order_index=0, question_text="Explain hooks.",
        question_type="text", category="frontend", difficulty="intermediate", time_limit_seconds=300,
    )
    db_session.add(question)
    db_session.flush()
    db_session.add(AssessmentAnswer(
        session_id=report.session_id, assessment_question_id=question.id,
        question_bank_id="anon-text-q", order_index=0, answer_text="Hi, I am Zara Hidden and hooks keep state.",
    ))
    report.report_json = {
        **(report.report_json or {}),
        "strengths": ["Zara Hidden explains state clearly"],
        "growth_areas": ["Zara should test more"],
        "question_wise_scores": [{
            "question_id": question.id, "question_text": "Explain hooks.", "score": 70,
            "feedback": "Zara Hidden covered useState.", "evidence_found": ["Zara named useEffect"],
        }],
    }
    db_session.commit()

    detail = client.get(f"{V1}/recruiter/candidates/{profile['id']}", headers=recruiter).json()["latest_report"]
    transcript = client.get(f"{V1}/recruiter/candidates/{profile['id']}/transcript", headers=recruiter)
    assert transcript.status_code == 200, transcript.text
    leaked = [detail["strengths"], detail["growth_areas"], detail["question_feedback_preview"], transcript.json()["items"]]
    assert "Zara" not in str(leaked)


def test_notifications_read_state_and_ownership(client: TestClient, db_session: Session) -> None:
    candidate, profile = _candidate(client, db_session, "notif@example.com")
    recruiter = _recruiter(client, "notif-r@example.com")
    _bid(client, recruiter, profile["id"])
    count = client.get(f"{V1}/notifications/unread-count", headers=candidate).json()["unread_count"]
    assert count == 1
    note = _unread(client, candidate)[0]
    assert client.post(f"{V1}/notifications/{note['id']}/read", headers=recruiter).status_code == 404
    assert client.post(f"{V1}/notifications/{note['id']}/read", headers=candidate).json()["read_at"]
    assert client.get(f"{V1}/notifications/unread-count", headers=candidate).json()["unread_count"] == 0
    _bid(client, _recruiter(client, "notif-r2@example.com"), profile["id"])
    assert client.post(f"{V1}/notifications/read-all", headers=candidate).json()["unread_count"] == 0


def test_publishing_alerts_recruiters_with_matching_saved_search(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    recruiter = _recruiter(client, "alert-r@example.com")
    quiet = _recruiter(client, "alert-quiet@example.com")
    client.post(f"{V1}/recruiter/saved-searches", json={"name": "UI", "query": "frontend react ui engineer"}, headers=recruiter)
    client.post(f"{V1}/recruiter/saved-searches", json={"name": "ML", "query": "ml model rag embeddings pytorch"}, headers=quiet)

    user = signup(client, "alert-c@example.com", "candidate")
    profile = create_candidate_profile(client, user["access_token"], profile_visibility=False)
    report = create_report(db_session, profile["id"], published=False, verified_score=82)
    publish_report(db_session, db_session.get(EvaluationReport, report.id))

    assert any(row["type"] == "new_candidate_match" for row in _unread(client, recruiter))
    assert not any(row["type"] == "new_candidate_match" for row in _unread(client, quiet))
