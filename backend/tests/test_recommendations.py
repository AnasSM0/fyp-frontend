"""Phase 6: recommendation feed from saved searches, preferences and history."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.services.search_demo_seed import seed_search_demo_data
from tests.test_semantic_matching_v2 import _use_topic_provider


def _recruiter(client: TestClient, email: str) -> dict:
    response = client.post("/auth/signup", json={"email": email, "password": "password123", "role": "recruiter"})
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _feed(client: TestClient, headers: dict, limit: int = 6) -> dict:
    response = client.get("/api/v1/recruiter/recommendations", params={"limit": limit}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_unpersonalized_feed_ranks_by_verified_score(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    feed = _feed(client, _recruiter(client, "rec-none@example.com"))
    assert feed["personalized"] is False
    scores = [item["candidate"]["verified_score"] for item in feed["items"]]
    assert scores == sorted(scores, reverse=True)
    assert feed["items"][0]["reason"] == "Top verified candidate"


def test_saved_search_drives_feed_and_crud(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    headers = _recruiter(client, "rec-saved@example.com")
    created = client.post(
        "/api/v1/recruiter/saved-searches",
        json={"name": "UI hires", "query": "frontend react ui engineer"},
        headers=headers,
    )
    assert created.status_code == 201
    assert [row["name"] for row in client.get("/api/v1/recruiter/saved-searches", headers=headers).json()] == ["UI hires"]

    feed = _feed(client, headers)
    assert feed["personalized"] is True
    top = feed["items"][0]
    assert "Frontend" in top["candidate"]["target_role"]
    assert "UI hires" in top["reason"]

    other = _recruiter(client, "rec-other@example.com")
    assert client.delete(f"/api/v1/recruiter/saved-searches/{created.json()['id']}", headers=other).status_code == 404
    assert client.delete(f"/api/v1/recruiter/saved-searches/{created.json()['id']}", headers=headers).status_code == 204


def test_hiring_preferences_and_min_score(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    headers = _recruiter(client, "rec-prefs@example.com")
    saved = client.put(
        "/profiles/company/me",
        json={"company_name": "Acme", "preferred_roles": ["ML engineer"], "preferred_skills": ["RAG", "embeddings"], "min_verified_score": 83},
        headers=headers,
    )
    assert saved.status_code == 200
    feed = _feed(client, headers)
    assert "AI/ML" in feed["items"][0]["candidate"]["target_role"]
    assert feed["items"][0]["reason"] == "Matches your hiring preferences"
    assert all(item["candidate"]["verified_score"] >= 83 for item in feed["items"])

    # partial update keeps preferences
    client.put("/profiles/company/me", json={"industry": "Fintech"}, headers=headers)
    profile = client.get("/profiles/company/me", headers=headers).json()
    assert profile["preferred_skills"] == ["RAG", "embeddings"]


def test_recent_searches_personalize_and_contacted_candidates_drop_out(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    headers = _recruiter(client, "rec-history@example.com")
    search = client.get("/api/v1/recruiter/candidates/search", params={"q": "server-side python api services"}, headers=headers)
    assert search.status_code == 200
    feed = _feed(client, headers)
    assert feed["personalized"] is True
    top = feed["items"][0]["candidate"]
    assert "Backend" in top["target_role"]
    assert "recent search" in feed["items"][0]["reason"]

    assert client.post(f"/api/v1/recruiter/shortlist/{top['candidate_id']}", headers=headers).status_code in (200, 201)
    feed = _feed(client, headers, limit=24)
    assert top["candidate_id"] not in {item["candidate"]["candidate_id"] for item in feed["items"]}
