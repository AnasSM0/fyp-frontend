"""Coding question scoring: hidden tests 70% + AI grade 30%; coding is 25% of ai_test_score."""
from types import SimpleNamespace

from app.schemas.evaluation import AICompactQuestionEvaluation
from app.services.evaluation_service import (
    compact_question_to_answer_evaluation,
    compressed_question_rubric,
    question_wise_scores,
)
from app.services.scoring_service import aggregate_answer_scores, combined_coding_score
from tests.test_evaluations import cap_test_evaluation

RUNNABLE_RUBRIC = {
    "execution": {
        "kind": "function",
        "function_name": "double",
        "signature": {"params": [{"name": "x", "type": "int"}], "returns": "int"},
        "languages": ["python"],
        "starter": {"python": "def double(x):\n    pass\n"},
        "examples": [{"name": "one", "args": [1], "expected": 2}],
        "hidden": [{"name": "h1", "args": [2], "expected": 4}],
        "reference": {"python": "def double(x):\n    return 2 * x\n"},
    }
}
OLD_FORMAT_RUBRIC = {"execution": {"execution_supported": True, "test_cases": []}}


def answer(rubric=None, hidden=None, question_type="coding", code="x", category="coding"):
    metadata = {"hidden_tests": hidden} if hidden is not None else {}
    question = SimpleNamespace(
        category=category, question_type=question_type, scoring_rubric=rubric or {},
        question_text="q", difficulty="medium", kind="planned", expected_concepts=[],
    )
    return SimpleNamespace(
        id="a", assessment_question_id="q", question_bank_id=None, order_index=0,
        answer_text="t", code_text=code, answer_metadata=metadata, ai_evaluation={},
        assessment_question=question,
    )


def runnable(hidden, ai=80):
    return answer(RUNNABLE_RUBRIC, hidden), cap_test_evaluation(ai)


def conceptual(score):
    return answer(None, None, question_type="conceptual", code=None, category="backend"), cap_test_evaluation(score)


def aggregate(pairs):
    return aggregate_answer_scores([a for a, _ in pairs], [e for _, e in pairs])


def hidden(status, passed, total):
    return {"status": status, "passed": passed, "total": total, "language": "python"}


def test_all_tests_pass_and_ai_80_gives_94() -> None:
    assert combined_coding_score(hidden("passed", 5, 5), 80) == 94


def test_no_tests_pass_caps_at_30_percent_of_ai() -> None:
    assert combined_coding_score(hidden("failed", 0, 5), 100) == 30


def test_compile_error_scores_ai_part_only_times_point_three() -> None:
    assert combined_coding_score(hidden("compile_error", 0, 5), 80) == 24
    # even a stored passed count cannot lift a compile error
    assert combined_coding_score(hidden("compile_error", 3, 5), 80) == 24


def test_not_run_uses_ai_score() -> None:
    assert combined_coding_score(hidden("not_run", 0, 5), 80) == 80
    assert combined_coding_score(None, 80) == 80
    assert combined_coding_score(hidden("passed", 0, 0), 80) == 80  # no tests: AI only, no divide by zero


def test_combined_clamps_inputs() -> None:
    assert combined_coding_score(hidden("passed", 9, 5), 150) == 100
    assert combined_coding_score(hidden("failed", -3, 5), -20) == 0


def test_coding_is_exactly_quarter_of_ai_test_score() -> None:
    pairs = [conceptual(60), conceptual(60), runnable(hidden("passed", 5, 5), ai=100)]
    result = aggregate(pairs)
    assert result["coding_score"] == 100
    assert result["ai_test_score"] == 70  # 0.75 * 60 + 0.25 * 100


def test_no_coding_answer_keeps_old_formula() -> None:
    result = aggregate([conceptual(60), conceptual(60)])
    assert result["coding_score"] is None
    assert result["ai_test_score"] == 61  # today's formula, code-quality fallback 70 included


def test_old_format_spec_is_not_runnable_and_unrun_coding_uses_ai() -> None:
    result = aggregate([conceptual(60), (answer(OLD_FORMAT_RUBRIC, None), cap_test_evaluation(90))])
    assert result["coding_score"] is None
    assert result["ai_test_score"] == 76  # today's formula over both answers
    result = aggregate([conceptual(60), runnable(None, ai=80)])
    assert result["coding_score"] == 80
    assert result["ai_test_score"] == 65  # 0.75 * 60 + 0.25 * 80


def test_only_coding_answer_is_the_whole_score() -> None:
    assert aggregate([runnable(hidden("passed", 5, 5), ai=80)])["ai_test_score"] == 94


def test_two_runnable_answers_average_and_are_excluded_from_others() -> None:
    pairs = [conceptual(60), runnable(hidden("passed", 5, 5), ai=100), runnable(hidden("failed", 0, 5), ai=100)]
    result = aggregate(pairs)
    assert result["coding_score"] == 65  # mean(100, 30)
    assert result["ai_test_score"] == round(0.75 * 60 + 0.25 * 65)


def test_batch_mode_respects_weighting() -> None:
    def compact(score):
        return compact_question_to_answer_evaluation(
            AICompactQuestionEvaluation(question_id="q", score=score, answer_status="answered")
        )

    batch = [(answer(None, None, question_type="conceptual", code=None, category="backend"), compact(60)),
             (answer(RUNNABLE_RUBRIC, hidden("failed", 2, 4)), compact(80))]
    result = aggregate(batch)
    assert result["coding_score"] == round(0.7 * 50 + 0.3 * 80)  # 59
    assert result["ai_test_score"] == round(0.75 * 60 + 0.25 * 59)


def test_question_rows_carry_test_fields_without_per_test_names() -> None:
    ran = runnable(hidden("failed", 2, 4), ai=80)
    unrun = runnable(hidden("not_run", 0, 4), ai=80)
    text = conceptual(60)
    rows = question_wise_scores([ran[0], unrun[0], text[0]], [ran[1], unrun[1], text[1]])
    assert (rows[0]["tests_passed"], rows[0]["tests_total"], rows[0]["ai_part"]) == (2, 4, 80)
    assert rows[0]["combined"] == round(0.7 * 50 + 0.3 * 80) == rows[0]["score"]
    assert (rows[1]["tests_passed"], rows[1]["tests_total"], rows[1]["combined"]) == (None, None, 80)
    assert "tests_passed" not in rows[2] and "combined" not in rows[2]
    assert "h1" not in str(rows[0])


def test_ai_batch_payload_marks_runnable_questions() -> None:
    runnable_answer = runnable(None)[0]
    assert compressed_question_rubric(runnable_answer)["execution_supported"] is True
    assert compressed_question_rubric(conceptual(60)[0])["execution_supported"] is False


def test_quarter_is_exact_when_no_other_answer_requires_code() -> None:
    assert aggregate([conceptual(60), runnable(hidden("passed", 5, 5), ai=100)])["ai_test_score"] == 70
    assert aggregate([conceptual(0), runnable(hidden("passed", 5, 5), ai=100)])["ai_test_score"] == 25


def test_other_answer_requiring_code_keeps_todays_formula_over_others() -> None:
    other_code = (answer(None, None, question_type="coding", code="y", category="coding"), cap_test_evaluation(60))
    pairs = [other_code, conceptual(60), runnable(hidden("passed", 5, 5), ai=100)]
    others = aggregate([other_code, conceptual(60)])["ai_test_score"]
    assert aggregate(pairs)["ai_test_score"] == round(0.75 * others + 0.25 * 100)
