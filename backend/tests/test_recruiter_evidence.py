"""Phase 8: server-verified code runs, transcript, communication analysis, analytics."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentAnswer
from app.models.evaluation import EvaluationReport
from app.services.communication_analysis_service import analyze_answer, summarize
from tests.test_assessment_evidence import THOROUGH, _complete_session, _generate, _use_stub_evaluation
from tests.test_code_execution import auth_header, candidate_with_session


def test_only_server_runs_of_the_submitted_code_count(client: TestClient, db_session: Session) -> None:
    user, session, question = candidate_with_session(client, db_session, "server-run@example.com")
    headers = auth_header(user["access_token"])
    code = "def solve(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n    return []\n"
    run = client.post(
        f"/assessments/sessions/{session.id}/questions/{question.id}/run-code",
        json={"language": "python", "code": code},
        headers=headers,
    )
    assert run.status_code == 200
    forged = {"status": "passed", "passed_count": 99, "failed_count": 0, "total_count": 99}
    submitted = client.post(
        f"/assessments/sessions/{session.id}/answers",
        json={
            "assessment_question_id": question.id,
            "code_text": code,
            "answer_text": "Hash map lookup.",
            "duration_seconds": 300,
            "metadata": {"latest_run_result": forged},
        },
        headers=headers,
    )
    assert submitted.status_code == 200
    answer = db_session.get(AssessmentAnswer, submitted.json()["answer"]["id"])
    assert answer.answer_metadata["run_result_source"] == "server"
    assert answer.answer_metadata["latest_run_result"]["total_count"] == run.json()["total_count"] != 99


def test_communication_analysis_signals() -> None:
    hesitant = analyze_answer("I think maybe it is a cache issue, I'm not sure. Probably the index is missing, I guess.")
    decisive = analyze_answer(
        "First, I would reproduce it. Then I would check the query plan because the root cause is usually a "
        "missing index. Finally I would add the index, which means reads stay fast."
    )
    assert hesitant["analyzed"] and decisive["analyzed"]
    assert decisive["confidence_score"] > hesitant["confidence_score"]
    assert hesitant["hedging_quotes"]
    assert decisive["structure_score"] > hesitant["structure_score"]
    assert analyze_answer("ok")["analyzed"] is False
    summary = summarize([hesitant, decisive], [70, 80])
    assert summary["ai_communication_score"] == 75 and summary["confidence_label"] in {"confident", "measured", "hesitant"}


def test_recruiter_transcript_and_analytics(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch)
    headers, session_id = _complete_session(client, db_session, "transcript@example.com", text=THOROUGH)
    report = _generate(client, headers, session_id)
    db_session.get(EvaluationReport, report["id"]).verified_score = 80
    db_session.commit()
    assert client.post(f"/evaluations/reports/{report['id']}/publish", headers=headers).status_code == 200

    recruiter = client.post("/auth/signup", json={"email": "transcript-r@example.com", "password": "password123", "role": "recruiter"}).json()
    rh = {"Authorization": f"Bearer {recruiter['access_token']}"}
    candidate_id = report["candidate_id"]
    transcript = client.get(f"/api/v1/recruiter/candidates/{candidate_id}/transcript", headers=rh)
    assert transcript.status_code == 200, transcript.text
    body = transcript.json()
    assert body["items"] and all(item["question_text"] for item in body["items"])
    assert any(item["answer_text"] == THOROUGH for item in body["items"])
    assert body["communication_summary"]["answers_analysed"] >= 1
    assert "method" in body["communication_summary"]

    candidate_token = headers
    assert client.get(f"/api/v1/recruiter/candidates/{candidate_id}/transcript", headers=candidate_token).status_code == 403

    analytics = client.get("/api/v1/recruiter/analytics", headers=rh).json()
    assert analytics["bids_sent"] == 0 and analytics["reputation"]["bids_last_90_days"] == 0


def test_recruiter_transcript_carries_the_coding_split(client: TestClient, db_session: Session, monkeypatch) -> None:
    """A runnable coding question's hidden-test counts and 70/30 split reach the recruiter
    transcript (counts only); other questions carry none."""
    _use_stub_evaluation(monkeypatch)
    headers, session_id = _complete_session(client, db_session, "transcript-coding@example.com", text=THOROUGH)
    report = _generate(client, headers, session_id)
    row = db_session.get(EvaluationReport, report["id"])
    rows = [dict(item) for item in row.report_json["question_wise_scores"]]
    rows[0].update({
        "code_tests": {"status": "failed", "passed": 9, "total": 13, "language": "python", "ai_only": False},
        "tests_passed": 9, "tests_total": 13, "ai_part": 65, "combined": 68,
    })
    row.report_json = {**row.report_json, "question_wise_scores": rows}
    row.verified_score = 80
    db_session.commit()
    assert client.post(f"/evaluations/reports/{report['id']}/publish", headers=headers).status_code == 200

    recruiter = client.post("/auth/signup", json={"email": "transcript-coding-r@example.com", "password": "password123", "role": "recruiter"}).json()
    rh = {"Authorization": f"Bearer {recruiter['access_token']}"}
    items = client.get(f"/api/v1/recruiter/candidates/{report['candidate_id']}/transcript", headers=rh).json()["items"]
    coding = next(item for item in items if item["question_id"] == rows[0].get("question_id", rows[0].get("assessment_question_id")))
    assert (coding["tests_passed"], coding["tests_total"], coding["ai_part"], coding["combined"]) == (9, 13, 65, 68)
    assert coding["code_tests"]["status"] == "failed"
    by_id = {row.get("question_id", row.get("assessment_question_id")): row for row in rows}
    for item in items:
        assert item["ai_part"] == by_id.get(item["question_id"], {}).get("ai_part")
        assert set(item["code_tests"] or {}) <= {"status", "passed", "total", "language", "ai_only", "note"}
