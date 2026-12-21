"""The AI prompt receives the hidden-test summary: status and counts, never test data."""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentAnswer
from app.services.evaluation_service import compact_code_run_summary
from tests.test_deepseek_provider import provider as deepseek_provider
from tests.test_evaluations import BatchCountingProvider, auth_header, eval_settings, make_completed_session
from tests.test_openrouter_provider import ANSWER_JSON, fake_answer, fake_profile
from tests.test_openrouter_provider import provider as openrouter_provider

HIDDEN = {
    "status": "failed",
    "passed": 9,
    "total": 13,
    "language": "python",
    "runtime_ms": 512,
    "tests": [{"index": i, "passed": i < 9} for i in range(13)],
}
SUMMARY = {"status": "failed", "passed": 9, "total": 13}


@pytest.mark.parametrize("make", [deepseek_provider, openrouter_provider], ids=["deepseek", "openrouter"])
def test_answer_prompt_gets_hidden_test_counts_only(monkeypatch, make):
    provider = make()
    prompts: list[str] = []

    def fake_chat(*, prompt, **_kwargs):
        prompts.append(prompt)
        return ANSWER_JSON

    monkeypatch.setattr(provider, "_chat_completion", fake_chat)
    answer = fake_answer(code_text="def solve(x):\n    return x", question_type="coding", metadata={"hidden_tests": HIDDEN})
    provider.evaluate_answer(fake_profile(), answer)
    prompt = prompts[0]
    assert f"'hidden_tests': {SUMMARY!r}" in prompt
    assert "'index'" not in prompt and "runtime_ms" not in prompt


def test_answer_prompt_keeps_the_examples_run_beside_the_hidden_counts(monkeypatch):
    provider = openrouter_provider()
    prompts: list[str] = []
    monkeypatch.setattr(provider, "_chat_completion", lambda *, model, prompt, max_tokens: prompts.append(prompt) or ANSWER_JSON)
    metadata = {"latest_run_result": {"status": "passed", "passed_count": 2}, "hidden_tests": {**HIDDEN, "status": "not_run", "passed": 0, "tests": []}}
    provider.evaluate_answer(fake_profile(), fake_answer(code_text="x = 1", question_type="coding", metadata=metadata))
    assert "'passed_count': 2" in prompts[0]
    assert "'hidden_tests': {'status': 'not_run', 'passed': 0, 'total': 13}" in prompts[0]


def test_compact_code_run_summary_carries_hidden_counts():
    assert compact_code_run_summary(None, HIDDEN) == {"hidden_tests": SUMMARY}
    assert compact_code_run_summary(None, None) is None
    with_run = compact_code_run_summary({"status": "passed", "passed_count": 2, "test_results": []}, HIDDEN)
    assert with_run["hidden_tests"] == SUMMARY and with_run["passed_count"] == 2
    assert "hidden_tests" not in compact_code_run_summary({"status": "passed"}, None)


def test_batch_payload_gets_hidden_counts_only(client: TestClient, db_session: Session, monkeypatch) -> None:
    provider = BatchCountingProvider()
    monkeypatch.setattr(
        "app.services.evaluation_service.get_settings",
        lambda: eval_settings(batch_evaluation_enabled=True, ai_required_for_evaluation=True, allow_stub_evaluation=False),
    )
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: provider)
    candidate, session_id = make_completed_session(client, db_session, "batch-hidden-counts@example.com")
    answer = db_session.query(AssessmentAnswer).filter_by(session_id=session_id).order_by(AssessmentAnswer.order_index).first()
    answer.answer_metadata = {**(answer.answer_metadata or {}), "hidden_tests": HIDDEN}
    db_session.commit()

    response = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=auth_header(candidate["access_token"]))
    assert response.status_code == 200
    summaries = [item["answer"]["code_run_summary"] for item in provider.last_payload["questions"]]
    assert {"hidden_tests": SUMMARY} in summaries
    dumped = json.dumps(provider.last_payload)
    assert '"index"' not in dumped and '"runtime_ms": 512' not in dumped
