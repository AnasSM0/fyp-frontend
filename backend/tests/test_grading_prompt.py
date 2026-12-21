from types import SimpleNamespace

from app.services.ai_provider import batch_evaluation_user_prompt
from app.services.evaluation_service import build_batch_evaluation_payload, strongly_compress_batch_payload

LONG = "x" * 300


def make_answer(rubric: dict) -> SimpleNamespace:
    question = SimpleNamespace(
        question_text="Explain indexes.",
        question_type="technical",
        category="databases",
        difficulty="medium",
        expected_concepts=["b-tree"],
        scoring_rubric=rubric,
        options=None,
        correct_option_id=None,
        metadata_json={},
    )
    return SimpleNamespace(
        id="a1",
        assessment_question_id="q1",
        assessment_question=question,
        order_index=0,
        answer_text="An index speeds up lookups.",
        code_text=None,
        answer_metadata={},
        status="answered",
        skipped=False,
    )


def build(rubric: dict) -> dict:
    profile = SimpleNamespace(target_role="Backend", experience_level="junior", tech_stack=[], skills=[])
    session = SimpleNamespace(
        id="s1", target_role="Backend", experience_level="junior", selected_difficulty="medium", total_questions=1
    )
    return build_batch_evaluation_payload(profile, session, [make_answer(rubric)], SimpleNamespace(model_dump=lambda: {}))


def question_of(payload: dict) -> dict:
    return payload["questions"][0]["question"]


def test_payload_carries_grade_guide() -> None:
    payload = build({"excellent": LONG, "adequate": "adequate text", "poor": "poor text"})
    guide = question_of(payload)["grade_guide"]
    assert set(guide) == {"excellent", "adequate", "poor"}
    assert len(guide["excellent"]) <= 160
    assert guide["adequate"] == "adequate text"


def test_grade_guide_survives_compression() -> None:
    payload = build({"excellent": LONG, "adequate": LONG, "poor": "poor text"})
    guide = question_of(strongly_compress_batch_payload(payload))["grade_guide"]
    assert set(guide) == {"excellent", "adequate", "poor"}
    assert len(guide["excellent"]) <= 90
    assert guide["poor"] == "poor text"


def test_no_guide_when_rubric_lacks_bands() -> None:
    payload = build({"must_have_concepts": ["b-tree"]})
    assert "grade_guide" not in question_of(payload)
    assert "grade_guide" not in question_of(strongly_compress_batch_payload(payload))


def test_prompt_has_scale_and_rules() -> None:
    prompt = batch_evaluation_user_prompt({"questions": []})
    for needle in ("0-15", "16-35", "36-55", "56-75", "76-90", "91-100", "35", "grade_guide", "not_run", "wrong_core_claim", "off_topic"):
        assert needle in prompt


def test_prompt_tells_model_when_to_flag_off_topic() -> None:
    prompt = batch_evaluation_user_prompt({"questions": []})
    assert "addresses a different question or topic than the one asked" in prompt
    assert "CSRF" in prompt
