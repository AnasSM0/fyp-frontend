"""Phase 4: evidence-linked skill tags and server-side integrity analysis."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.integrity import IntegrityEvent
from app.models.profile import CandidateProfile
from app.services.gemini_provider import FallbackAIProvider
from app.services.integrity_analysis_service import jaccard, shingles
from app.services.question_bank_seed import seed_question_bank
from app.services.skill_tags_service import derive_verified_skills, level_for
from tests.test_assessments import auth_header, create_candidate_profile, signup
from tests.test_evaluations import eval_settings

THOROUGH = (
    "I would clarify requirements first, then define API boundaries with typed schemas, validate inputs, add "
    "database indexes for the main query paths, cache hot reads with clear invalidation, handle timeouts and "
    "retries, write tests for edge cases, and monitor latency and error rates after release to catch regressions."
)
CODE = (
    "def solve(nums, target):\n"
    "    seen = {}\n"
    "    for index, value in enumerate(nums):\n"
    "        complement = target - value\n"
    "        if complement in seen:\n"
    "            return [seen[complement], index]\n"
    "        seen[value] = index\n"
    "    return []\n"
)


def _use_stub_evaluation(monkeypatch) -> None:
    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: FallbackAIProvider(None))


def _complete_session(
    client: TestClient,
    db_session: Session,
    email: str,
    *,
    text: str = THOROUGH,
    duration: int = 240,
    seed: bool = True,
) -> tuple[dict, str]:
    if seed:
        seed_question_bank(db_session)
    candidate = signup(client, email, "candidate")
    create_candidate_profile(client, candidate["access_token"])
    headers = auth_header(candidate["access_token"])
    detail = client.post("/assessments/sessions", json={}, headers=headers).json()
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    while question is not None:
        payload = {"assessment_question_id": question["id"], "duration_seconds": duration, "metadata": {}}
        if question.get("objective_question") and question.get("objective_options"):
            payload["selected_option_id"] = question["objective_options"][0]["id"]
        else:
            payload["answer_text"] = text
            if question["question_type"] in {"coding", "code_reasoning"}:
                payload["code_text"] = CODE
        response = client.post(f"/assessments/sessions/{session_id}/answers", json=payload, headers=headers)
        assert response.status_code == 200, response.text
        question = response.json()["next_question"]
    assert client.post(f"/assessments/sessions/{session_id}/finish", json={}, headers=headers).status_code == 200
    return headers, session_id


def _generate(client: TestClient, headers: dict, session_id: str) -> dict:
    response = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


# --- skill tags ----------------------------------------------------------------

def test_derive_verified_skills_links_evidence() -> None:
    rows = [
        {"question_id": "q1", "score": 85, "skill_area": "api_design", "evaluation": {"expected_concepts_covered": ["React Hooks"]}},
        {"question_id": "q2", "score": 75, "skill_area": "api_design", "evaluation": {"expected_concepts_covered": []}},
        {"question_id": "q3", "score": 20, "skill_area": "database", "evaluation": {"expected_concepts_covered": ["Normalization"]}},
    ]
    tags = {tag["skill"]: tag for tag in derive_verified_skills(rows)}
    assert tags["Api Design"]["evidence_question_ids"] == ["q1", "q2"]
    assert tags["Api Design"]["score"] == 80 and tags["Api Design"]["level"] == "advanced"
    assert tags["React Hooks"]["level"] == "advanced"
    assert "Database" not in tags and "Normalization" not in tags  # not demonstrated
    assert level_for(65) == "proficient" and level_for(45) == "developing"


def test_report_persists_verified_skills_on_profile_and_search(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch)
    headers, session_id = _complete_session(client, db_session, "skills@example.com")
    report = _generate(client, headers, session_id)

    skills = report["report_json"]["verified_skills"]
    assert skills, "report should carry assessment-derived skill tags"
    question_ids = {item["question_id"] for item in report["report_json"]["question_wise_scores"]}
    for tag in skills:
        assert tag["evidence_question_ids"] and set(tag["evidence_question_ids"]) <= question_ids
    profile = client.get("/profiles/candidate/me", headers=headers).json()
    assert [tag["skill"] for tag in profile["verified_skills"]] == [tag["skill"] for tag in skills]


# --- integrity -----------------------------------------------------------------

def test_client_severity_is_ignored_and_server_types_rejected(client: TestClient, db_session: Session) -> None:
    seed_question_bank(db_session)
    candidate = signup(client, "severity@example.com", "candidate")
    create_candidate_profile(client, candidate["access_token"])
    headers = auth_header(candidate["access_token"])
    session_id = client.post("/assessments/sessions", json={}, headers=headers).json()["session"]["id"]

    sent = client.post(
        "/integrity/events",
        json={"session_id": session_id, "event_type": "TAB_HIDDEN", "severity": "low"},
        headers=headers,
    )
    assert sent.status_code in (200, 201), sent.text
    assert sent.json()["severity"] == "medium"

    forged = client.post(
        "/integrity/events",
        json={"session_id": session_id, "event_type": "CODE_SIMILARITY"},
        headers=headers,
    )
    assert forged.status_code == 422


def test_fast_answers_are_flagged_on_submit(client: TestClient, db_session: Session) -> None:
    long_text = THOROUGH * 2  # ~700 characters
    _, session_id = _complete_session(client, db_session, "fast@example.com", text=long_text, duration=5)
    flags = db_session.scalars(
        select(IntegrityEvent).where(
            IntegrityEvent.session_id == session_id, IntegrityEvent.event_type == "FAST_RESPONSE_ANOMALY"
        )
    ).all()
    assert flags and all(flag.details_json["chars_per_second"] > 15 for flag in flags)


def test_copied_answers_across_candidates_are_flagged(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch)
    _complete_session(client, db_session, "original@example.com")
    headers, session_id = _complete_session(client, db_session, "copier@example.com", seed=False)
    report = _generate(client, headers, session_id)

    evidence = report["report_json"]["integrity_evidence"]
    similarity = [item for item in evidence if item["type"] == "CODE_SIMILARITY"]
    assert similarity and similarity[0]["similarity"] >= 0.85
    assert "matched_session_id" in similarity[0]
    assert report["integrity_score"] < 100


def test_ai_phrasing_and_paste_heavy_evidence(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch)
    ai_text = "Certainly! Great question. " + THOROUGH + " In conclusion, I hope this helps."
    headers, session_id = _complete_session(client, db_session, "ai-text@example.com", text=ai_text)
    db_session.add(
        IntegrityEvent(
            session_id=session_id,
            candidate_id=db_session.scalar(select(CandidateProfile.id)),
            event_type="PASTE_ATTEMPT",
            severity="medium",
            details_json={"pasted_chars": 5000},
            duration_ms=0,
            occurred_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc),
        )
    )
    db_session.commit()
    report = _generate(client, headers, session_id)
    types = {item["type"] for item in report["report_json"]["integrity_evidence"]}
    assert "AI_TEXT_PATTERN" in types
    assert "PASTE_HEAVY" in types
    explanation = next(item for item in report["report_json"]["integrity_evidence"] if item["type"] == "AI_TEXT_PATTERN")
    assert "assistant-style phrasing" in explanation["explanation"].lower()


def test_shingle_similarity_basics() -> None:
    assert jaccard(shingles(CODE), shingles(CODE)) == 1.0
    assert jaccard(shingles(CODE), shingles(THOROUGH)) < 0.1
