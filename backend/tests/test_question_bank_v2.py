"""Phase 4: question bank grown toward ~500, validated, de-duplicated, no repeats on retake."""

from __future__ import annotations

from collections import Counter

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services.assessment_service import ASSESSMENT_BUCKET_PLAN, question_bucket
from app.services.question_bank_seed import (
    GENERATED_BANK_DIR,
    QUESTION_BANK,
    load_generated_questions,
    question_problems,
    seed_question_bank,
)
from tests.test_assessments import auth_header, create_candidate_profile, signup

ROLES = ("frontend", "backend", "full_stack", "ai_ml", "database", "general")


def _bank() -> list[dict]:
    return list(QUESTION_BANK) + load_generated_questions(existing=QUESTION_BANK)


def test_generated_files_are_valid_json_records() -> None:
    import json

    files = sorted(GENERATED_BANK_DIR.glob("*.json"))
    assert {path.stem for path in files} >= set(ROLES)
    invalid = []
    for path in files:
        for item in json.loads(path.read_text(encoding="utf-8")):
            problems = question_problems(item)
            if problems:
                invalid.append((path.name, item.get("id"), problems))
    assert not invalid, invalid[:5]


def test_bank_size_and_coverage() -> None:
    bank = _bank()
    assert len(bank) >= 450, len(bank)
    assert len({item["id"] for item in bank}) == len(bank)
    coverage = Counter(
        (item["role"], item["difficulty"], question_bucket(item["question_type"], item["category"], item["question_text"]))
        for item in bank
    )
    gaps = [
        (role, difficulty, bucket)
        for role in ROLES
        for difficulty in ("beginner", "intermediate", "advanced")
        for bucket in set(ASSESSMENT_BUCKET_PLAN)
        if coverage[(role, difficulty, bucket)] < 2
    ]
    assert not gaps, gaps


def test_generated_questions_are_marked_unreviewed() -> None:
    generated = load_generated_questions(existing=QUESTION_BANK)
    assert generated and all(item["scoring_rubric"]["provenance"]["reviewed"] is False for item in generated)


def test_retake_gets_new_questions(client: TestClient, db_session: Session, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "question_bank_include_generated", True)
    seed_question_bank(db_session)
    candidate = signup(client, "retake@example.com", "candidate")
    create_candidate_profile(client, candidate["access_token"], target_role="Backend Developer")
    headers = auth_header(candidate["access_token"])

    first = client.post("/assessments/sessions", json={}, headers=headers).json()
    first_ids = {question["question_bank_id"] for question in first["questions"]}
    second = client.post("/assessments/sessions", json={"force_new": True}, headers=headers).json()
    second_ids = {question["question_bank_id"] for question in second["questions"]}

    assert second["session"]["id"] != first["session"]["id"]
    assert not first_ids & second_ids, first_ids & second_ids
