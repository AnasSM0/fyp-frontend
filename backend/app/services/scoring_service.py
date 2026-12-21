from statistics import mean

from app.models.assessment import AssessmentAnswer
from app.models.profile import CandidateProfile
from app.schemas.evaluation import AIAnswerEvaluation, AIProjectQualityEvaluation
from app.services.code_execution_service import execution_spec


def clamp_score(value: float) -> int:
    return int(round(max(0, min(100, value))))


# Verified Score formula. Proposal: 50% AI + 30% GitHub + 20% GPA. GitHub analysis
# is out of scope (decision 3 Dec 2026), so the remaining 50:20 ratio becomes 70:30.
SCORE_VERSION = "v2_70ai_30gpa"
AI_ASSESSMENT_WEIGHT = 0.70
GPA_WEIGHT = 0.30
ALLOWED_GPA_SCALES = (4.0, 5.0, 10.0)


class GPARequiredError(ValueError):
    """Raised when a candidate has no usable GPA and scale."""


def gpa_problem(gpa: float | None, gpa_scale: float | None) -> str | None:
    if gpa is None or gpa_scale is None:
        return "Add your GPA and its scale (out of 4, 5 or 10) to your profile."
    if gpa_scale not in ALLOWED_GPA_SCALES:
        return "GPA scale must be 4, 5 or 10."
    if gpa < 0 or gpa > gpa_scale:
        return f"GPA must be between 0 and {gpa_scale:g}."
    return None


def normalize_gpa(gpa: float | None, gpa_scale: float | None) -> int:
    problem = gpa_problem(gpa, gpa_scale)
    if problem:
        raise GPARequiredError(problem)
    return clamp_score((gpa / gpa_scale) * 100)


def capped_project_quality(profile: CandidateProfile, raw_score: int) -> tuple[int, str]:
    has_links = bool(profile.portfolio_url or profile.linkedin_url or profile.resume_url)
    has_profile_evidence = bool(profile.target_role and profile.skills and profile.tech_stack)
    if not has_links and not has_profile_evidence:
        return min(raw_score, 55), "weak_profile_cap_55"
    if not has_links:
        return min(raw_score, 55), "missing_project_links_cap_55"
    return min(raw_score, 75), "profile_metadata_only_cap_75"


def average(values: list[int], fallback: int = 70) -> int:
    return clamp_score(mean(values)) if values else fallback


def answer_requires_code(answer: AssessmentAnswer) -> bool:
    question = answer.assessment_question
    question_type = (question.question_type or "").lower()
    category = (question.category or "").lower()
    scoring_rubric = question.scoring_rubric or {}
    execution = scoring_rubric.get("execution") if isinstance(scoring_rubric, dict) else {}
    return bool(
        answer.code_text
        or question_type in {"coding", "debugging"}
        or any(token in category for token in ["coding", "debugging", "implementation", "code"])
        or (isinstance(execution, dict) and execution.get("execution_supported"))
        or is_runnable_coding(answer)
    )


# Within a runnable coding question hidden tests weigh 70% and the AI's grade 30%;
# the question as a whole weighs 25% of the interview's ai_test_score.
HIDDEN_TESTS_WEIGHT = 0.70
AI_GRADE_WEIGHT = 0.30
CODING_QUESTION_WEIGHT = 0.25


def is_runnable_coding(answer: AssessmentAnswer) -> bool:
    """True when the question has a valid execution spec (it ran in the code runner)."""
    return execution_spec(answer.assessment_question) is not None


def combined_coding_score(hidden: dict | None, ai_score: int) -> int:
    """Question score for a runnable coding answer: 70% hidden tests, 30% AI grade.

    No usable test result (none stored, not run, or a spec with no tests) means the
    AI grade alone. A compile error counts as 0 tests passed."""
    ai = clamp_score(ai_score)
    if not isinstance(hidden, dict) or hidden.get("status") == "not_run":
        return ai
    total = int(hidden.get("total") or 0)
    if total <= 0:
        return ai
    passed = 0 if hidden.get("status") == "compile_error" else max(0, min(total, int(hidden.get("passed") or 0)))
    return clamp_score(HIDDEN_TESTS_WEIGHT * passed / total * 100 + AI_GRADE_WEIGHT * ai)


def evaluation_ai_score(evaluation: AIAnswerEvaluation) -> int:
    return clamp_score(
        (
            evaluation.technical_accuracy
            + evaluation.problem_solving
            + evaluation.communication_clarity
            + evaluation.reasoning_depth
            + evaluation.code_quality
        )
        / 5
    )


def hidden_tests_record(answer: AssessmentAnswer) -> dict | None:
    record = (getattr(answer, "answer_metadata", None) or {}).get("hidden_tests")
    return record if isinstance(record, dict) else None


def _ai_test_formula(
    technical: int,
    problem_solving: int,
    reasoning: int,
    system_design: int,
    code_quality: int | None,
) -> int:
    """Today's ai_test_score formula. With no code-quality evidence (None) its 10%
    is dropped and the other weights are renormalized to sum to 1, so a fixed
    fallback never leaks into a score that must be exactly 75% others + 25% coding."""
    weighted = 0.35 * technical + 0.25 * problem_solving + 0.15 * reasoning + 0.15 * system_design
    if code_quality is None:
        return clamp_score(weighted / 0.90)
    return clamp_score(weighted + 0.10 * code_quality)


def _base_scores(
    answers: list[AssessmentAnswer],
    evaluations: list[AIAnswerEvaluation],
    *,
    drop_code_quality_if_no_code: bool = False,
) -> dict[str, int]:
    technical_score = average([item.technical_accuracy for item in evaluations])
    communication_score = average([item.communication_clarity for item in evaluations])
    problem_solving_score = average([item.problem_solving for item in evaluations])
    reasoning_score = average([item.reasoning_depth for item in evaluations])
    code_quality_values = [
        item.code_quality for answer, item in zip(answers, evaluations) if answer_requires_code(answer)
    ]
    has_code = bool(code_quality_values) or not drop_code_quality_if_no_code
    code_quality_score = average(code_quality_values, fallback=70)
    system_design_scores = [
        item.reasoning_depth
        for answer, item in zip(answers, evaluations)
        if answer.assessment_question.category == "system_design"
    ]
    system_design_score = average(
        system_design_scores,
        fallback=clamp_score((technical_score + problem_solving_score + reasoning_score) / 3),
    )
    ai_test_score = _ai_test_formula(
        technical_score,
        problem_solving_score,
        reasoning_score,
        system_design_score,
        code_quality_score if has_code else None,
    )
    return {
        "ai_test_score": ai_test_score,
        "technical_score": technical_score,
        "communication_score": communication_score,
        "problem_solving_score": problem_solving_score,
        "system_design_score": system_design_score,
        "code_quality_score": code_quality_score,
    }


def aggregate_answer_scores(
    answers: list[AssessmentAnswer],
    evaluations: list[AIAnswerEvaluation],
) -> dict[str, int | None]:
    scores: dict[str, int | None] = dict(_base_scores(answers, evaluations))
    pairs = list(zip(answers, evaluations))
    coding = [(a, e) for a, e in pairs if is_runnable_coding(a)]
    if not coding:
        scores["coding_score"] = None
        return scores
    coding_score = clamp_score(
        mean(combined_coding_score(hidden_tests_record(a), evaluation_ai_score(e)) for a, e in coding)
    )
    others = [(a, e) for a, e in pairs if not is_runnable_coding(a)]
    if others:
        other_score = _base_scores(
            [a for a, _ in others], [e for _, e in others], drop_code_quality_if_no_code=True
        )["ai_test_score"]
        scores["ai_test_score"] = clamp_score(
            (1 - CODING_QUESTION_WEIGHT) * other_score + CODING_QUESTION_WEIGHT * coding_score
        )
    else:
        scores["ai_test_score"] = coding_score
    scores["coding_score"] = coding_score
    return scores


def integrity_penalty(integrity_score: int) -> int:
    if integrity_score < 60:
        return 15
    if integrity_score < 75:
        return 8
    if integrity_score < 90:
        return 3
    return 0


def calculate_verified_score(
    ai_test_score: int,
    academic_score: int,
    integrity_score: int = 100,
) -> int:
    """Verified Score = 0.70 x AI assessment + 0.30 x GPA (0-100) - integrity penalty."""
    return clamp_score(
        AI_ASSESSMENT_WEIGHT * ai_test_score
        + GPA_WEIGHT * academic_score
        - integrity_penalty(integrity_score)
    )
