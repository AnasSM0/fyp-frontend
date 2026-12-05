from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.schemas.evaluation import AIBatchEvaluationDraft
from app.services import evaluation_service
from app.services.evaluation_service import (
    apply_deterministic_score_caps,
    compact_question_to_answer_evaluation,
    fallback_batch_evaluation,
    grade_answer_from_batch,
    objective_answer_evaluation,
)
from app.services.scoring_service import evaluation_ai_score
from tests.test_evaluations import (
    BatchCountingProvider,
    auth_header,
    eval_settings,
    make_completed_session,
)


STRONG_ANSWER = (
    "I would design PATCH /candidate/profile with a Pydantic partial-update schema, validate GPA and URL fields, "
    "return 422 for validation errors, 401 for missing auth, and 403 for a recruiter role. For example, if resume_url "
    "is invalid I would reject it before writing. The tradeoff is stricter validation may reject rough drafts, but it "
    "keeps recruiter-visible data reliable."
)

GENERIC_ANSWER = (
    "I would clarify requirements, follow best practices, handle edge cases, "
    "test thoroughly, and make it scalable."
)


def transient_answer(answer_text: str, *, answer_id: int | None = 1, ai_evaluation: dict | None = None):
    question = SimpleNamespace(
        question_text="Design an API endpoint for candidate profile updates. Include validation and error handling.",
        question_type="conceptual",
        category="api-design",
        expected_concepts=["API endpoint", "validation", "error handling"],
    )
    return SimpleNamespace(
        id=answer_id,
        answer_text=answer_text,
        code_text=None,
        answer_metadata={},
        ai_evaluation=ai_evaluation,
        assessment_question=question,
    )


def compact(score: int = 82):
    draft = AIBatchEvaluationDraft(
        question_evaluations=[
            {
                "question_id": "q1",
                "score": score,
                "answer_status": "answered",
                "skill_area": "api-design",
                "strengths": ["validation"],
                "missing_concepts": [],
                "feedback": "Reasonable answer.",
                "improvement_tip": "Add specifics.",
            }
        ]
    )
    return draft.question_evaluations[0]


def test_shared_path_matches_live_branches() -> None:
    # MCQ: objective result wins, status "answered".
    objective = {
        "objective_question": True,
        "score": 100,
        "is_correct": True,
        "selected_option_text": "Option A",
    }
    mcq = transient_answer("A", ai_evaluation={"objective_result": objective})
    expected_mcq, _ = apply_deterministic_score_caps(mcq, objective_answer_evaluation(mcq, objective), None)
    status, evaluation, metadata = grade_answer_from_batch(mcq, None)
    assert status == "answered"
    assert evaluation_ai_score(evaluation) == evaluation_ai_score(expected_mcq)
    assert "applied_score_caps" in metadata

    # Skipped (no persisted id): score 0.
    skipped = transient_answer("", answer_id=None)
    status, evaluation, _ = grade_answer_from_batch(skipped, None)
    assert status == "skipped"
    assert evaluation_ai_score(evaluation) == 0

    # Compact missing: fallback routes to the insufficient evaluation (12), insufficient_response.
    missing = transient_answer(STRONG_ANSWER)
    expected_missing, _ = apply_deterministic_score_caps(
        missing, fallback_batch_evaluation(missing, "insufficient_response"), None
    )
    status, evaluation, _ = grade_answer_from_batch(missing, None)
    assert status == "insufficient_response"
    assert evaluation_ai_score(evaluation) == evaluation_ai_score(expected_missing) == 12

    # Normal: compact score 82, then deterministic caps (generic answer capped).
    normal = transient_answer(GENERIC_ANSWER)
    normal_compact = compact(82)
    expected_normal, expected_meta = apply_deterministic_score_caps(
        normal, compact_question_to_answer_evaluation(normal_compact), normal_compact
    )
    status, evaluation, metadata = grade_answer_from_batch(normal, normal_compact)
    assert status == "answered"
    assert evaluation_ai_score(evaluation) == evaluation_ai_score(expected_normal)
    assert evaluation_ai_score(evaluation) < 82
    assert metadata["applied_score_caps"] == expected_meta["applied_score_caps"]


def test_live_report_uses_shared_function(client: TestClient, db_session: Session, monkeypatch) -> None:
    provider = BatchCountingProvider()
    monkeypatch.setattr(
        "app.services.evaluation_service.get_settings",
        lambda: eval_settings(
            batch_evaluation_enabled=True,
            ai_required_for_evaluation=True,
            allow_stub_evaluation=False,
        ),
    )
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: provider)
    real = evaluation_service.grade_answer_from_batch
    calls: list[object] = []

    def spy(answer, compact_evaluation):
        calls.append(answer)
        return real(answer, compact_evaluation)

    monkeypatch.setattr("app.services.evaluation_service.grade_answer_from_batch", spy)
    candidate, session_id = make_completed_session(client, db_session, "shared-path-spy@example.com")

    response = client.post(
        f"/evaluations/sessions/{session_id}/generate",
        json={},
        headers=auth_header(candidate["access_token"]),
    )

    assert response.status_code == 200
    question_scores = response.json()["report_json"]["question_wise_scores"]
    assert len(calls) == len(question_scores) > 0
