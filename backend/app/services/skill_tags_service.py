"""Automated skill tagging (proposal: "After the interview, the AI automatically
extracts and tags the student's specific proficiencies").

Each evaluated answer contributes its AI-assigned skill area plus the concrete
concepts the evaluator found covered (e.g. "React Hooks", "Database
Normalization"). Tags are aggregated across answers with the question IDs that
evidence them, so every tag on a profile can be traced back to an answer.
"""

from __future__ import annotations

from collections import defaultdict
from statistics import mean

MIN_TAG_SCORE = 40  # below this the answer did not demonstrate the skill
MAX_TAGS = 15


def _display(value: str) -> str:
    text = " ".join(str(value).replace("_", " ").split())
    if not text:
        return ""
    # Keep acronyms and existing capitals (e.g. "SQL", "React Hooks"); title-case plain lower-case text.
    return text if any(char.isupper() for char in text) else text.title()


def level_for(score: float) -> str:
    if score >= 80:
        return "advanced"
    if score >= 60:
        return "proficient"
    return "developing"


def derive_verified_skills(question_wise_scores: list[dict]) -> list[dict]:
    scores: dict[str, list[float]] = defaultdict(list)
    evidence: dict[str, list[str]] = defaultdict(list)
    names: dict[str, str] = {}
    for item in question_wise_scores or []:
        score = item.get("score")
        question_id = item.get("question_id") or item.get("assessment_question_id")
        if score is None or question_id is None:
            continue
        evaluation = item.get("evaluation") or {}
        candidates = [item.get("skill_area") or item.get("category")]
        candidates += list(evaluation.get("expected_concepts_covered") or [])
        seen: set[str] = set()
        for raw in candidates:
            name = _display(raw or "")
            key = name.lower()
            if not name or key in {"general", "none", "n/a"} or key in seen or len(name) > 60:
                continue
            seen.add(key)
            names.setdefault(key, name)
            scores[key].append(float(score))
            evidence[key].append(str(question_id))
    tags = []
    for key, values in scores.items():
        average = round(mean(values), 1)
        if average < MIN_TAG_SCORE:
            continue
        tags.append(
            {
                "skill": names[key],
                "level": level_for(average),
                "score": average,
                "evidence_question_ids": evidence[key],
                "source": "assessment",
            }
        )
    tags.sort(key=lambda tag: (-tag["score"], -len(tag["evidence_question_ids"]), tag["skill"]))
    return tags[:MAX_TAGS]


def verified_skill_names(tags: list[dict] | None) -> list[str]:
    return [tag["skill"] for tag in tags or [] if isinstance(tag, dict) and tag.get("skill")]
