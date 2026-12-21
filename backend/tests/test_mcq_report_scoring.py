from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentAnswer
from app.services.gemini_provider import FallbackAIProvider
from tests.test_assessments import seed_objective_questions
from tests.test_evaluations import auth_header, create_candidate_profile, eval_settings, signup


def test_per_answer_report_scores_mcq_by_option_checked(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    # batch_evaluation_enabled=False: the per-answer path must not let the AI grade an MCQ's option text.
    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: FallbackAIProvider(None))
    seed_objective_questions(db_session)
    candidate = signup(client, "mcq-per-answer@example.com", "candidate")
    create_candidate_profile(client, candidate["access_token"])
    headers = auth_header(candidate["access_token"])
    started = client.post("/assessments/sessions", json={}, headers=headers).json()
    session_id = started["session"]["id"]

    picks: dict[str, str] = {}
    current = started["current_question"]
    while current is not None:
        pick = "a" if not picks else "b"  # first answer correct, the rest wrong
        picks[current["id"]] = pick
        response = client.post(
            f"/assessments/sessions/{session_id}/answers",
            json={"assessment_question_id": current["id"], "selected_option_id": pick, "duration_seconds": 20, "metadata": {}},
            headers=headers,
        )
        assert response.status_code == 200
        current = response.json()["next_question"]
    assert client.post(f"/assessments/sessions/{session_id}/finish", json={}, headers=headers).status_code == 200

    report = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=headers)
    assert report.status_code == 200

    answers = db_session.scalars(select(AssessmentAnswer)).all()
    assert len(answers) == len(picks) >= 2
    for answer in answers:
        db_session.refresh(answer)
        expected = 100 if picks[answer.assessment_question_id] == "a" else 0
        assert answer.ai_evaluation["technical_accuracy"] == expected
        assert answer.ai_evaluation["applied_score_caps"] == []
        assert answer.ai_evaluation["objective_result"]["is_correct"] is (expected == 100)
