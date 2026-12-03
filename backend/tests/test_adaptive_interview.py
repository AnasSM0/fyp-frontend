"""Phase 3: adaptive follow-up questions (proposal: Adaptive Questioning Logic)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.services import assessment_service
from app.services.interviewer_chain import (
    MAX_FOLLOW_UPS_PER_SESSION,
    FollowUpContext,
    FollowUpDecision,
    HeuristicFollowUpDecider,
    LangChainFollowUpDecider,
    build_follow_up_decider,
    decide_follow_up,
)
from app.services.question_bank_seed import seed_question_bank
from tests.test_assessments import auth_header, create_candidate_profile, signup

SHORT_ANSWER = "I would use a cache."
LONG_ANSWER = (
    "I would clarify requirements, define API boundaries, validate inputs with typed schemas, add indexes for the "
    "main query paths, cache hot reads, handle errors and timeouts explicitly, write tests for edge cases and "
    "monitor latency and error rates after release so regressions are caught early and fixed quickly."
)


class AlwaysAsk:
    name = "test-always"

    def __init__(self) -> None:
        self.calls = 0

    def decide(self, context: FollowUpContext) -> FollowUpDecision:
        self.calls += 1
        return FollowUpDecision(ask=True, question_text=f"Follow-up on: {context.question_text[:40]}", reason="probe")


class Exploding:
    name = "test-explodes"

    def decide(self, context: FollowUpContext) -> FollowUpDecision:
        raise TimeoutError("provider timed out")


def start_session(client: TestClient, db_session: Session, email: str) -> tuple[dict, dict]:
    seed_question_bank(db_session)
    candidate = signup(client, email, "candidate")
    create_candidate_profile(client, candidate["access_token"])
    headers = auth_header(candidate["access_token"])
    detail = client.post("/assessments/sessions", json={}, headers=headers).json()
    return headers, detail


def answer(client: TestClient, headers: dict, session_id: str, question: dict, text: str = SHORT_ANSWER) -> dict:
    payload = {"assessment_question_id": question["id"], "duration_seconds": 90, "metadata": {}}
    if question.get("objective_question") and question.get("objective_options"):
        payload["selected_option_id"] = question["objective_options"][0]["id"]
    else:
        payload["answer_text"] = text
        if question["question_type"] in {"coding", "code_reasoning"}:
            payload["code_text"] = "def solve(nums, target):\n    return []\n"
    response = client.post(f"/assessments/sessions/{session_id}/answers", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def use_decider(monkeypatch, decider) -> None:
    monkeypatch.setattr(assessment_service, "build_follow_up_decider", lambda: decider)


def run_until_follow_up(client: TestClient, headers: dict, detail: dict) -> tuple[dict, dict, int]:
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    while question is not None:
        result = answer(client, headers, session_id, question)
        nxt = result["next_question"]
        if nxt is not None and nxt["kind"] == "follow_up":
            return question, result, session_id
        question = nxt
    raise AssertionError("no eligible question produced a follow-up")


def test_follow_up_inserted_right_after_parent(client: TestClient, db_session: Session, monkeypatch) -> None:
    use_decider(monkeypatch, AlwaysAsk())
    headers, detail = start_session(client, db_session, "adaptive-insert@example.com")
    planned_total = detail["progress"]["total"]

    parent, result, session_id = run_until_follow_up(client, headers, detail)
    follow_up = result["next_question"]

    assert follow_up["parent_question_id"] == parent["id"]
    assert follow_up["order_index"] == parent["order_index"] + 1
    assert result["progress"]["total"] == planned_total + 1
    session = client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    orders = [question["order_index"] for question in session["questions"]]
    assert sorted(orders) == list(range(len(orders)))
    # Resuming the session shows the persisted follow-up as the current question.
    assert session["current_question"]["id"] == follow_up["id"]
    assert "follow_up_templates" not in follow_up["scoring_rubric"]


def test_no_follow_up_on_a_follow_up_and_session_finishes(client: TestClient, db_session: Session, monkeypatch) -> None:
    decider = AlwaysAsk()
    use_decider(monkeypatch, decider)
    headers, detail = start_session(client, db_session, "adaptive-chain@example.com")
    _, result, session_id = run_until_follow_up(client, headers, detail)

    after = answer(client, headers, session_id, result["next_question"], LONG_ANSWER)
    assert after["next_question"] is None or after["next_question"]["kind"] == "planned"

    question = after["next_question"]
    while question is not None:
        question = answer(client, headers, session_id, question)["next_question"]
    session = client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    follow_ups = [item for item in session["questions"] if item["kind"] == "follow_up"]
    assert 1 <= len(follow_ups) <= MAX_FOLLOW_UPS_PER_SESSION
    assert session["progress"]["is_complete"] is True
    assert client.post(f"/assessments/sessions/{session_id}/finish", json={}, headers=headers).status_code == 200


def test_provider_failure_never_blocks_the_interview(client: TestClient, db_session: Session, monkeypatch) -> None:
    use_decider(monkeypatch, Exploding())
    headers, detail = start_session(client, db_session, "adaptive-fail@example.com")
    session_id = detail["session"]["id"]
    planned_total = detail["progress"]["total"]
    question = detail["current_question"]
    while question is not None:
        result = answer(client, headers, session_id, question)
        assert result["next_question"] is None or result["next_question"]["kind"] == "planned"
        question = result["next_question"]
    assert result["progress"]["total"] == planned_total


def test_follow_up_mode_off_keeps_plan(client: TestClient, db_session: Session) -> None:
    headers, detail = start_session(client, db_session, "adaptive-off@example.com")
    first = answer(client, headers, detail["session"]["id"], detail["current_question"])
    assert first["progress"]["total"] == detail["progress"]["total"]


def test_heuristic_decider() -> None:
    decider = HeuristicFollowUpDecider()
    context = FollowUpContext(
        question_text="How would you design a rate limiter?",
        question_type="system_design",
        expected_concepts=["token bucket", "redis", "sliding window"],
        answer_text=SHORT_ANSWER,
        templates=["Which algorithm would you choose and why?"],
    )
    decision = decide_follow_up(decider, context)
    assert decision is not None and decision.question_text == "Which algorithm would you choose and why?"

    thorough = FollowUpContext(
        question_text=context.question_text,
        question_type="system_design",
        expected_concepts=["token bucket", "redis"],
        answer_text=LONG_ANSWER + " I would use a token bucket stored in redis with atomic scripts.",
    )
    assert decide_follow_up(decider, thorough) is None


def test_decider_selection(monkeypatch) -> None:
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "follow_up_mode", "off")
    assert build_follow_up_decider() is None
    monkeypatch.setattr(settings, "follow_up_mode", "heuristic")
    assert isinstance(build_follow_up_decider(), HeuristicFollowUpDecider)
    monkeypatch.setattr(settings, "follow_up_mode", "auto")
    monkeypatch.setattr(settings, "deepseek_api_key", "")
    assert isinstance(build_follow_up_decider(), HeuristicFollowUpDecider)
    monkeypatch.setattr(settings, "deepseek_api_key", "test-key-not-real")
    assert isinstance(build_follow_up_decider(), LangChainFollowUpDecider)


def test_langchain_decider_uses_structured_output(monkeypatch) -> None:
    decider = LangChainFollowUpDecider(api_key="test-key-not-real", model="deepseek-chat", base_url="https://api.deepseek.com", timeout_seconds=1)

    class FakeChain:
        def invoke(self, values):
            assert "Candidate answer" not in values  # values are template variables
            assert values["question_type"] == "scenario"
            return FollowUpDecision(ask=True, question_text="Why that index?", reason="vague")

    decider.chain = FakeChain()
    context = FollowUpContext("Q", "scenario", ["indexes"], "I add an index.")
    assert decide_follow_up(decider, context).question_text == "Why that index?"


@pytest.mark.postgres
def test_follow_up_shift_respects_unique_order_on_postgres(pg_client: TestClient, pg_session: Session, monkeypatch) -> None:
    use_decider(monkeypatch, AlwaysAsk())
    headers, detail = start_session(pg_client, pg_session, "adaptive-pg@example.com")
    _, result, session_id = run_until_follow_up(pg_client, headers, detail)
    session = pg_client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    orders = [question["order_index"] for question in session["questions"]]
    assert sorted(orders) == list(range(len(orders)))
    assert result["next_question"]["kind"] == "follow_up"


def test_report_includes_follow_up_answers(client: TestClient, db_session: Session, monkeypatch) -> None:
    from app.services.gemini_provider import FallbackAIProvider
    from tests.test_evaluations import eval_settings

    use_decider(monkeypatch, AlwaysAsk())
    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: FallbackAIProvider(None))
    headers, detail = start_session(client, db_session, "adaptive-report@example.com")
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    while question is not None:
        question = answer(client, headers, session_id, question, LONG_ANSWER)["next_question"]
    assert client.post(f"/assessments/sessions/{session_id}/finish", json={}, headers=headers).status_code == 200

    report = client.post(f"/evaluations/sessions/{session_id}/generate", json={}, headers=headers)
    assert report.status_code == 200, report.text
    session = client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    follow_up_ids = {item["id"] for item in session["questions"] if item["kind"] == "follow_up"}
    scored_ids = {
        item.get("question_id") or item.get("assessment_question_id")
        for item in report.json()["report_json"].get("question_wise_scores") or []
    }
    assert follow_up_ids and follow_up_ids <= scored_ids
