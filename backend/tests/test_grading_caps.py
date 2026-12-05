from app.schemas.evaluation import AICompactQuestionEvaluation
from app.services.evaluation_service import apply_deterministic_score_caps, grade_answer_from_batch
from tests.test_evaluations import cap_test_answer, cap_test_evaluation

QUESTION = "Explain how database indexing speeds up query lookups on large tables."
CONCEPTS = ["B-tree index", "query planner"]
LONG_UNRELATED = (
    "In my last project we shipped a mobile onboarding flow with animated transitions, "
    "polished typography and a very careful colour palette that stakeholders loved a lot."
)
ONE_SHARED = LONG_UNRELATED + " We also discussed database topics briefly."


def answer_for(text, **kwargs):
    return cap_test_answer(text, question_text=QUESTION, expected_concepts=CONCEPTS, category="databases", **kwargs)


def caps(metadata):
    return {item["reason"]: item["cap"] for item in metadata["applied_score_caps"]}


def test_model_off_topic_flag_caps() -> None:
    compact = AICompactQuestionEvaluation(generic_answer_flags=["off_topic"])
    evaluation, metadata = apply_deterministic_score_caps(answer_for(ONE_SHARED), cap_test_evaluation(), compact)

    assert evaluation.technical_accuracy <= 60
    assert caps(metadata)["answer_does_not_directly_address_question"] == 60


def test_off_topic_flag_ignored_for_mcq() -> None:
    answer = answer_for(
        "A B-tree index lets the database engine locate matching rows without scanning the whole table."
    )
    answer.ai_evaluation = {
        "objective_result": {
            "objective_question": True,
            "score": 100,
            "is_correct": True,
            "selected_option_text": "B-tree index",
        }
    }
    compact = AICompactQuestionEvaluation(score=100, generic_answer_flags=["off_topic"])
    _, evaluation, metadata = grade_answer_from_batch(answer, compact)

    assert evaluation.technical_accuracy == 100
    assert "answer_does_not_directly_address_question" not in caps(metadata)


def mcq_answer(option_text, *, is_correct=True, question_text=QUESTION, question_type="mcq", category="databases"):
    answer = cap_test_answer(
        option_text,
        question_text=question_text,
        question_type=question_type,
        category=category,
        expected_concepts=CONCEPTS,
    )
    answer.ai_evaluation = {
        "objective_result": {
            "objective_question": True,
            "score": 100 if is_correct else 0,
            "is_correct": is_correct,
            "selected_option_text": option_text,
        }
    }
    return answer


def test_correct_short_mcq_pick_is_not_capped() -> None:
    # "O(log n)" is 3 tokens with no technical-detail word: the very-short cap (45) used to fire.
    _, evaluation, metadata = grade_answer_from_batch(mcq_answer("O(log n)"), None)

    assert evaluation.technical_accuracy == 100
    assert metadata["applied_score_caps"] == []
    assert metadata["cap"] is None


def test_correct_mcq_pick_skips_every_text_cap() -> None:
    # A system-design MCQ asking for an example: example (75), trade-off (80), generic (65)
    # and off-topic (60) caps would all fire on this option text.
    answer = mcq_answer(
        "It depends on the use case",
        question_text="Which system design choice fits this architecture? Give a concrete example.",
        question_type="system_design",
        category="system design",
    )
    compact = AICompactQuestionEvaluation(score=100, generic_answer_flags=["off_topic", "generic"], suggested_score_cap=40)
    _, evaluation, metadata = grade_answer_from_batch(answer, compact)

    assert evaluation.technical_accuracy == 100
    assert metadata["applied_score_caps"] == []
    assert metadata["generic_answer_flags"] == []


def test_wrong_mcq_pick_still_scores_zero() -> None:
    _, evaluation, metadata = grade_answer_from_batch(mcq_answer("O(n^2)", is_correct=False), None)

    assert evaluation.technical_accuracy == 0
    assert metadata["applied_score_caps"] == []


def test_text_answer_with_same_text_is_still_capped() -> None:
    answer = cap_test_answer("O(log n)", question_text=QUESTION, expected_concepts=CONCEPTS, category="databases")
    _, metadata = apply_deterministic_score_caps(answer, cap_test_evaluation(), None)

    assert caps(metadata)["very_short_without_technical_detail"] == 45


def test_off_topic_flag_matches_case_insensitively() -> None:
    compact = AICompactQuestionEvaluation(generic_answer_flags=[" Off_Topic "])
    answer = answer_for(LONG_UNRELATED + " We tuned database lookups on one table.")
    evaluation, metadata = apply_deterministic_score_caps(answer, cap_test_evaluation(), compact)

    assert evaluation.technical_accuracy <= 60
    assert caps(metadata)["answer_does_not_directly_address_question"] == 60


def test_zero_overlap_caps_without_flag() -> None:
    evaluation, metadata = apply_deterministic_score_caps(answer_for(LONG_UNRELATED), cap_test_evaluation(), None)

    assert evaluation.technical_accuracy <= 60
    assert "off_topic" in metadata["generic_answer_flags"]


def test_one_shared_word_no_flag_not_capped() -> None:
    evaluation, metadata = apply_deterministic_score_caps(answer_for(ONE_SHARED), cap_test_evaluation(), None)

    assert "answer_does_not_directly_address_question" not in caps(metadata)
    assert evaluation.technical_accuracy == 92


def test_wrong_core_claim_flag_does_not_cap() -> None:
    model = cap_test_evaluation()
    assert model.technical_accuracy > 35
    compact = AICompactQuestionEvaluation(generic_answer_flags=["wrong_core_claim"])
    evaluation, metadata = apply_deterministic_score_caps(answer_for(ONE_SHARED), model, compact)

    assert evaluation.technical_accuracy == model.technical_accuracy
    assert evaluation.technical_accuracy > 35
    assert "wrong_core_claim" not in caps(metadata)


def test_code_text_exempts_off_topic_flag() -> None:
    answer = answer_for(ONE_SHARED)
    answer.code_text = "SELECT 1;"
    compact = AICompactQuestionEvaluation(generic_answer_flags=["off_topic"])
    _, metadata = apply_deterministic_score_caps(answer, cap_test_evaluation(), compact)

    assert "answer_does_not_directly_address_question" not in caps(metadata)


def test_flags_none_or_compact_missing_is_safe() -> None:
    compact = AICompactQuestionEvaluation.model_construct(generic_answer_flags=None, evidence_found=None, suggested_score_cap=None, feedback_summary="")
    for value in (None, compact):
        _, metadata = apply_deterministic_score_caps(answer_for(ONE_SHARED), cap_test_evaluation(), value)
        assert "wrong_core_claim" not in caps(metadata)


CODING_QUESTION = "Write a function that reverses a linked list. Example: 1->2->3 returns 3->2->1."


def coding_answer(answer_text, code_text, question_type="coding"):
    answer = cap_test_answer(
        answer_text,
        question_text=CODING_QUESTION,
        question_type=question_type,
        category="algorithms",
        expected_concepts=["linked list", "pointer reversal"],
    )
    answer.code_text = code_text
    return answer


def test_missing_example_cap_skips_code_answers() -> None:
    code = "def reverse(head):\n    prev = None\n    while head:\n        head.next, prev, head = prev, head, head.next\n    return prev"
    _, metadata = apply_deterministic_score_caps(coding_answer("", code), cap_test_evaluation(), None)

    assert "missing_required_concrete_example" not in caps(metadata)


def test_missing_example_cap_still_applies_to_text_answer() -> None:
    text = "I would reverse the linked list by walking the nodes and flipping each pointer one node at a time."
    _, metadata = apply_deterministic_score_caps(coding_answer(text, None), cap_test_evaluation(), None)
    assert caps(metadata)["missing_required_concrete_example"] == 75

    _, metadata = apply_deterministic_score_caps(coding_answer(text, "x = 1", question_type="conceptual"), cap_test_evaluation(), None)
    assert caps(metadata)["missing_required_concrete_example"] == 75
