from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentSession
from app.models.integrity import IntegrityEvent
from app.services.integrity_analysis_service import analyze_session_integrity
from app.services.integrity_service import summarize_integrity_events
from app.services.scoring_service import integrity_penalty
from tests.test_integrity import auth_header, start_session


def ev(event_type, severity, duration_ms=0, details=None):
    return SimpleNamespace(
        event_type=event_type, severity=severity, duration_ms=duration_ms, details_json=details
    )


def _post_batch(client, token, session_id, items):
    return client.post(
        "/integrity/events/batch",
        json={"events": [{"session_id": session_id, **item} for item in items]},
        headers=auth_header(token),
    )


def _camera_events(client, token, session_id):
    body = client.get(f"/integrity/sessions/{session_id}", headers=auth_header(token)).json()
    events = body["events"] if isinstance(body, dict) else body
    return [e for e in events if e["event_type"] == "CAMERA_DENIED"]


def test_camera_denied_caps_integrity_at_80():
    summary = summarize_integrity_events([ev("CAMERA_DENIED", "high", details={"reason": "declined"})])
    assert summary.integrity_score == 80
    assert summary.risk_level == "moderate"
    assert summary.penalty_breakdown["camera_off_cap"] is True
    assert "The camera was off for part or all of this assessment." in summary.summary
    assert integrity_penalty(80) == 3


def test_cap_never_raises_a_lower_score():
    events = [ev("MULTIPLE_FACES_DETECTED", "high") for _ in range(4)] + [
        ev("CAMERA_DENIED", "high", details={"reason": "denied"})
    ]
    summary = summarize_integrity_events(events)
    assert summary.integrity_score == 50
    assert summary.penalty_breakdown["camera_off_cap"] is False
    assert "camera was off" in summary.summary.lower()


def test_no_camera_event_no_cap():
    summary = summarize_integrity_events([ev("MULTIPLE_FACES_DETECTED", "high")])
    assert summary.integrity_score == 90
    assert summary.penalty_breakdown["camera_off_cap"] is False
    assert "camera was off" not in summary.summary.lower()


def test_camera_denied_same_reason_recorded_once(client: TestClient, db_session: Session) -> None:
    candidate, session_id, _ = start_session(client, db_session, "cam-once@example.com")
    token = candidate["access_token"]
    t = datetime.now(timezone.utc)
    response = _post_batch(
        client,
        token,
        session_id,
        [
            {"event_type": "CAMERA_DENIED", "details_json": {"reason": "declined"}, "occurred_at": t.isoformat()},
            {
                "event_type": "CAMERA_DENIED",
                "details_json": {"reason": "declined"},
                "occurred_at": (t + timedelta(seconds=10)).isoformat(),
            },
        ],
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["events"]) == 1
    assert body["ignored_duplicates"] == 1
    first_id = body["events"][0]["id"]
    single = client.post(
        "/integrity/events",
        json={
            "session_id": session_id,
            "event_type": "CAMERA_DENIED",
            "details_json": {"reason": "declined"},
            "occurred_at": (t + timedelta(seconds=20)).isoformat(),
        },
        headers=auth_header(token),
    )
    assert single.status_code == 200
    assert single.json()["id"] == first_id
    assert len(_camera_events(client, token, session_id)) == 1


def test_camera_stopped_recorded_each_time(client: TestClient, db_session: Session) -> None:
    candidate, session_id, _ = start_session(client, db_session, "cam-stopped@example.com")
    token = candidate["access_token"]
    t = datetime.now(timezone.utc)
    response = _post_batch(
        client,
        token,
        session_id,
        [
            {"event_type": "CAMERA_DENIED", "details_json": {"reason": "stopped"}, "occurred_at": t.isoformat()},
            {
                "event_type": "CAMERA_DENIED",
                "details_json": {"reason": "stopped"},
                "occurred_at": (t + timedelta(seconds=10)).isoformat(),
            },
        ],
    )
    assert len(response.json()["events"]) == 2
    assert len(_camera_events(client, token, session_id)) == 2


def test_camera_denied_different_reasons_both_kept(client: TestClient, db_session: Session) -> None:
    candidate, session_id, _ = start_session(client, db_session, "cam-diff@example.com")
    token = candidate["access_token"]
    t = datetime.now(timezone.utc)
    response = _post_batch(
        client,
        token,
        session_id,
        [
            {"event_type": "CAMERA_DENIED", "details_json": {"reason": "declined"}, "occurred_at": t.isoformat()},
            {
                "event_type": "CAMERA_DENIED",
                "details_json": {"reason": "denied"},
                "occurred_at": (t + timedelta(seconds=10)).isoformat(),
            },
        ],
    )
    assert len(response.json()["events"]) == 2
    assert len(_camera_events(client, token, session_id)) == 2


def test_paste_heavy_ignores_blocked_pastes(client: TestClient, db_session: Session) -> None:
    candidate, session_id, question_id = start_session(client, db_session, "paste-blocked@example.com")
    token = candidate["access_token"]
    answer = client.post(
        f"/assessments/sessions/{session_id}/answers",
        json={
            "assessment_question_id": question_id,
            "answer_text": "Short answer about the API contract.",
            "code_text": "",
            "duration_seconds": 100,
            "metadata": {},
        },
        headers=auth_header(token),
    )
    assert answer.status_code in (200, 201)
    session = db_session.get(AssessmentSession, session_id)

    def add_paste(details):
        db_session.add(
            IntegrityEvent(
                session_id=session_id,
                candidate_id=session.candidate_id,
                event_type="PASTE_ATTEMPT",
                severity="medium",
                details_json=details,
                duration_ms=0,
                occurred_at=datetime.now(timezone.utc),
            )
        )
        db_session.commit()
        db_session.refresh(session)

    add_paste({"pasted_chars": 5000, "blocked": True})
    assert "PASTE_HEAVY" not in {e["type"] for e in analyze_session_integrity(db_session, session)}
    add_paste({"pasted_chars": 5000})
    assert "PASTE_HEAVY" in {e["type"] for e in analyze_session_integrity(db_session, session)}
