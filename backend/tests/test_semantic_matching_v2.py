"""Phase 2: real semantic matching in the recruiter search (v1 API)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.vector_type import PGVECTOR_DIMENSIONS, pgvector_value
from app.models.semantic import CandidateEmbedding
from app.services.candidate_search_service import calibrated_semantic_percent
from app.services.embedding_provider import (
    EmbeddingResult,
    FallbackEmbeddingProvider,
    LocalEmbeddingProvider,
    normalize_vector,
)
from app.services.search_demo_seed import seed_search_demo_data

TOPICS = {
    0: {"backend", "server", "server-side", "api", "apis", "fastapi", "postgresql", "python", "services", "docker"},
    1: {"frontend", "react", "css", "ui", "typescript", "accessibility", "next.js"},
    2: {"ml", "ai/ml", "model", "rag", "embeddings", "pytorch", "llm"},
}


class TopicProvider:
    """Deterministic 384-d 'semantic' provider: one dimension per topic."""

    provider = "local"
    model = "test-topic-384"

    def _embed(self, text: str) -> EmbeddingResult:
        words = {word.strip(".,:;()").lower() for word in text.split()}
        vector = [0.01] * PGVECTOR_DIMENSIONS
        for index, topic_words in TOPICS.items():
            vector[index] += len(words & topic_words)
        vector = normalize_vector(vector)
        return EmbeddingResult(vector, self.provider, self.model, PGVECTOR_DIMENSIONS, False)

    embed_text = _embed
    embed_query = _embed

    def explain_match(self, payload: dict) -> str:
        return "topic match"


def topic_provider() -> FallbackEmbeddingProvider:
    return FallbackEmbeddingProvider(TopicProvider(), 64)


def _use_topic_provider(monkeypatch) -> None:
    for target in (
        "app.services.search_demo_seed.build_embedding_provider",
        "app.services.candidate_search_service.build_embedding_provider",
        "app.services.candidate_embedding_service.build_embedding_provider",
    ):
        monkeypatch.setattr(target, topic_provider)


def _recruiter_token(client: TestClient) -> str:
    response = client.post(
        "/auth/signup", json={"email": "vector-recruiter@example.com", "password": "password123", "role": "recruiter"}
    )
    assert response.status_code == 201
    return response.json()["access_token"]


def _search(client: TestClient, token: str, q: str) -> dict:
    response = client.get(
        "/api/v1/recruiter/candidates/search",
        params={"q": q, "page_size": 10},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    return response.json()


def test_calibrated_semantic_percent_spreads_bge_band() -> None:
    assert calibrated_semantic_percent(0.35) == 0
    assert calibrated_semantic_percent(0.60) == 50
    assert calibrated_semantic_percent(0.85) == 100
    assert calibrated_semantic_percent(0.95) == 100


def test_pgvector_value_only_accepts_column_width() -> None:
    assert pgvector_value([0.1] * PGVECTOR_DIMENSIONS) is not None
    assert pgvector_value([0.1] * 64) is None
    assert pgvector_value(None) is None


def test_stub_embeddings_report_keyword_mode(client: TestClient, db_session) -> None:
    seed_search_demo_data(db_session)  # default provider in tests is the hash stub
    body = _search(client, _recruiter_token(client), "server-side python services")
    assert body["matching_mode"] == "keyword_fallback"


def test_vector_mode_ranks_by_meaning_on_sqlite(client: TestClient, db_session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    body = _search(client, _recruiter_token(client), "someone who builds server-side services and APIs")
    assert body["matching_mode"] == "vector"
    assert "Backend" in body["items"][0]["target_role"]
    assert "Semantic match" in body["items"][0]["match_explanation"]


def test_embedding_text_excludes_candidate_name(db_session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(db_session)
    texts = db_session.scalars(select(CandidateEmbedding.embedding_text)).all()
    assert texts
    assert not any("Hamza Khan" in text or "Candidate:" in text for text in texts)


@pytest.mark.postgres
def test_vector_search_uses_pgvector_on_postgres(pg_client: TestClient, pg_session, monkeypatch) -> None:
    _use_topic_provider(monkeypatch)
    seed_search_demo_data(pg_session)
    stored = pg_session.scalars(select(CandidateEmbedding)).all()
    assert stored and all(row.embedding is not None for row in stored)

    calls: list[int] = []
    import app.services.candidate_search_service as search_service

    original = search_service._pgvector_cosines

    def spy(db, ids, vector):
        calls.append(len(ids))
        return original(db, ids, vector)

    monkeypatch.setattr(search_service, "_pgvector_cosines", spy)
    body = _search(pg_client, _recruiter_token(pg_client), "frontend react ui engineer")
    assert calls, "pgvector <=> path was not used"
    assert body["matching_mode"] == "vector"
    assert "Frontend" in body["items"][0]["target_role"]


@pytest.mark.slow
def test_real_model_ranks_paraphrased_job_description() -> None:
    provider = LocalEmbeddingProvider("BAAI/bge-small-en-v1.5")
    profiles = {
        "backend": "Target role: Backend Engineer. Skills: Python, FastAPI, PostgreSQL, REST APIs, Docker.",
        "frontend": "Target role: Frontend Engineer. Skills: React, TypeScript, CSS, accessibility.",
        "ml": "Target role: AI/ML Engineer. Skills: PyTorch, model training, RAG, embeddings.",
    }
    from app.services.candidate_search_service import cosine_similarity

    query = provider.embed_query("Need a student who knows Python and has built scalable server-side services")
    ranked = sorted(
        profiles,
        key=lambda key: cosine_similarity(query.vector, provider.embed_text(profiles[key]).vector),
        reverse=True,
    )
    assert ranked[0] == "backend"
    assert query.dimensions == PGVECTOR_DIMENSIONS


@pytest.mark.slow
def test_demo_queries_keep_their_top_results_with_thirty_samples(client: TestClient, db_session, monkeypatch) -> None:
    """The defence demo script relies on these rankings with the real local encoder."""
    local = FallbackEmbeddingProvider(LocalEmbeddingProvider("BAAI/bge-small-en-v1.5"), 64)
    for target in (
        "app.services.search_demo_seed.build_embedding_provider",
        "app.services.candidate_search_service.build_embedding_provider",
        "app.services.candidate_embedding_service.build_embedding_provider",
    ):
        monkeypatch.setattr(target, lambda: local)
    seed_search_demo_data(db_session)
    token = _recruiter_token(client)

    def names(query: str) -> list[str]:
        body = _search(client, token, query)
        assert body["matching_mode"] == "vector"
        return [item["full_name"] for item in body["items"]]

    backend = names("built scalable server-side services")
    assert set(backend[:2]) == {"Hamza Khan", "Ayesha Malik"}, backend[:5]
    assert names("someone who builds accessible user interfaces")[0] == "Maya Iqbal"
