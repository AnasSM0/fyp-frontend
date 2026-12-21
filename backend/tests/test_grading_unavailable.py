from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.evaluation import EvaluationReport
from app.services.ai_provider import FallbackAIProvider
from tests.test_evaluations import auth_header, eval_settings, make_completed_session


def test_stub_answer_returns_503_coded(client: TestClient, db_session: Session, monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.evaluation_service.get_settings",
        lambda: eval_settings(
            batch_evaluation_enabled=True,
            ai_required_for_evaluation=True,
            allow_stub_evaluation=False,
        ),
    )
    monkeypatch.setattr(
        "app.services.evaluation_service.build_ai_provider",
        lambda _: FallbackAIProvider(None, requested_provider="openrouter"),
    )
    candidate, session_id = make_completed_session(client, db_session, "stub-answer-coded@example.com")

    response = client.post(
        f"/evaluations/sessions/{session_id}/generate",
        json={},
        headers=auth_header(candidate["access_token"]),
    )

    assert response.status_code == 503
    detail = response.json()["detail"]
    assert detail["code"] == "ai_provider_unavailable"
    assert detail["provider_metadata"]["actual_provider"] == "stub"
    assert db_session.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session_id)) is None
