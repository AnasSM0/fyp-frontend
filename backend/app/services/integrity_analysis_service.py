"""Server-side integrity analysis (proposal: "monitors response patterns,
time-to-answer, and linguistic consistency to detect if a student is using
external AI tools or copy-pasting code").

Browser events (tab switches, paste, copy) come from the client. The checks here
run on the server, so a candidate cannot switch them off:

- FAST_RESPONSE_ANOMALY: an answer produced faster than a person types.
- PASTE_HEAVY: most of the submitted text arrived through paste events.
- CODE_SIMILARITY: code or long text nearly identical to another candidate's
  answer to the same bank question (token-shingle Jaccard).
- AI_TEXT_PATTERN: stock AI-assistant phrasing, or a sharp style shift between
  this candidate's own answers (linguistic consistency).

Each signal is stored as an IntegrityEvent (so it feeds the integrity score)
and returned as reviewable evidence for the report. Signals are evidence for a
human reviewer, not automatic proof of cheating.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from statistics import median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentAnswer, AssessmentQuestion, AssessmentSession
from app.models.integrity import IntegrityEvent

WORD_RE = re.compile(r"[A-Za-z0-9_']+")
SENTENCE_RE = re.compile(r"[.!?]+(?:\s|$)")

# About 180 words per minute; sustained faster input is not typing.
MAX_HUMAN_CHARS_PER_SECOND = 15
MIN_CHARS_FOR_SPEED_CHECK = 300
PASTE_SHARE_THRESHOLD = 0.5
MIN_PASTED_CHARS = 200
SIMILARITY_THRESHOLD = 0.85
SHINGLE_SIZE = 5
MIN_TOKENS_FOR_SIMILARITY = 25
AI_PHRASES = (
    "as an ai",
    "as a language model",
    "i hope this helps",
    "certainly!",
    "great question",
    "in conclusion,",
    "it's important to note",
    "it is important to note",
    "delve into",
    "let's dive",
    "here's a breakdown",
    "here is a breakdown",
    "in summary,",
)


def _tokens(text: str) -> list[str]:
    return [token.lower() for token in WORD_RE.findall(text or "")]


def shingles(text: str, size: int = SHINGLE_SIZE) -> set[tuple[str, ...]]:
    tokens = _tokens(text)
    if len(tokens) < size:
        return {tuple(tokens)} if tokens else set()
    return {tuple(tokens[index : index + size]) for index in range(len(tokens) - size + 1)}


def jaccard(left: set, right: set) -> float:
    if not left or not right:
        return 0.0
    return len(left & right) / len(left | right)


def _answer_body(answer: AssessmentAnswer) -> str:
    return "\n".join(part for part in (answer.answer_text, answer.code_text) if part)


def _has_event(db: Session, session_id: str, event_type: str, key: str) -> bool:
    rows = db.scalars(
        select(IntegrityEvent).where(IntegrityEvent.session_id == session_id, IntegrityEvent.event_type == event_type)
    ).all()
    return any((row.details_json or {}).get("dedupe_key") == key for row in rows)


def record_server_event(
    db: Session,
    session: AssessmentSession,
    event_type: str,
    severity: str,
    details: dict,
    key: str,
) -> dict | None:
    if _has_event(db, session.id, event_type, key):
        return None
    payload = {**details, "dedupe_key": key, "source": "server_analysis"}
    db.add(
        IntegrityEvent(
            session_id=session.id,
            candidate_id=session.candidate_id,
            event_type=event_type,
            severity=severity,
            details_json=payload,
            duration_ms=0,
            occurred_at=datetime.now(timezone.utc),
        )
    )
    return {"type": event_type, "severity": severity, **details}


def check_answer_speed(
    db: Session, session: AssessmentSession, question: AssessmentQuestion, answer: AssessmentAnswer
) -> dict | None:
    """Called on every answer submit; flags input faster than human typing."""
    chars = len(_answer_body(answer))
    seconds = max(int(answer.duration_seconds or 0), 1)
    rate = chars / seconds
    if chars < MIN_CHARS_FOR_SPEED_CHECK or rate <= MAX_HUMAN_CHARS_PER_SECOND:
        return None
    return record_server_event(
        db,
        session,
        "FAST_RESPONSE_ANOMALY",
        "medium",
        {
            "question_id": question.id,
            "chars": chars,
            "seconds": seconds,
            "chars_per_second": round(rate, 1),
            "explanation": f"{chars} characters in {seconds}s ({round(rate, 1)}/s); typing is rarely above {MAX_HUMAN_CHARS_PER_SECOND}/s.",
        },
        key=f"speed:{question.id}",
    )


def _paste_evidence(db: Session, session: AssessmentSession, answers: list[AssessmentAnswer]) -> dict | None:
    events = db.scalars(
        select(IntegrityEvent).where(IntegrityEvent.session_id == session.id, IntegrityEvent.event_type == "PASTE_ATTEMPT")
    ).all()
    pasted = sum(
        int((event.details_json or {}).get("pasted_chars") or 0)
        for event in events
        if not (event.details_json or {}).get("blocked")
    )
    written = sum(len(_answer_body(answer)) for answer in answers)
    if pasted < MIN_PASTED_CHARS or written == 0:
        return None
    share = min(1.0, pasted / written)
    if share < PASTE_SHARE_THRESHOLD:
        return None
    return record_server_event(
        db,
        session,
        "PASTE_HEAVY",
        "medium",
        {
            "pasted_chars": pasted,
            "answer_chars": written,
            "paste_share": round(share, 2),
            "explanation": f"About {round(share * 100)}% of submitted text arrived through paste events.",
        },
        key="paste:session",
    )


def _similarity_evidence(db: Session, session: AssessmentSession, answers: list[AssessmentAnswer]) -> list[dict]:
    evidence: list[dict] = []
    for answer in answers:
        body = _answer_body(answer)
        if len(_tokens(body)) < MIN_TOKENS_FOR_SIMILARITY or not answer.question_bank_id:
            continue
        mine = shingles(body)
        others = db.scalars(
            select(AssessmentAnswer).where(
                AssessmentAnswer.question_bank_id == answer.question_bank_id,
                AssessmentAnswer.session_id != session.id,
            )
        ).all()
        best, best_session = 0.0, None
        for other in others:
            if other.session and other.session.candidate_id == session.candidate_id:
                continue  # a candidate's own retake is not plagiarism
            score = jaccard(mine, shingles(_answer_body(other)))
            if score > best:
                best, best_session = score, other.session_id
        if best >= SIMILARITY_THRESHOLD:
            item = record_server_event(
                db,
                session,
                "CODE_SIMILARITY",
                "high",
                {
                    "question_id": answer.assessment_question_id,
                    "similarity": round(best, 2),
                    "matched_session_id": best_session,
                    "explanation": f"Answer is {round(best * 100)}% identical (5-token shingles) to another candidate's answer to the same question.",
                },
                key=f"similarity:{answer.assessment_question_id}",
            )
            if item:
                evidence.append(item)
    return evidence


def _style(text: str) -> tuple[float, float] | None:
    words = _tokens(text)
    if len(words) < 40:
        return None
    sentences = max(1, len(SENTENCE_RE.findall(text)))
    avg_word = sum(len(word) for word in words) / len(words)
    return avg_word, len(words) / sentences


def _ai_pattern_evidence(db: Session, session: AssessmentSession, answers: list[AssessmentAnswer]) -> list[dict]:
    evidence: list[dict] = []
    styles = {answer.id: _style(answer.answer_text or "") for answer in answers}
    measured = [value for value in styles.values() if value is not None]
    median_word = median(value[0] for value in measured) if len(measured) >= 3 else None
    median_sentence = median(value[1] for value in measured) if len(measured) >= 3 else None
    for answer in answers:
        text = (answer.answer_text or "").lower()
        phrases = [phrase for phrase in AI_PHRASES if phrase in text]
        style = styles.get(answer.id)
        style_shift = (
            style is not None
            and median_word is not None
            and (style[0] > median_word * 1.3 and style[1] > median_sentence * 1.6)
        )
        if not phrases and not style_shift:
            continue
        reasons = []
        if phrases:
            reasons.append(f"assistant-style phrasing: {', '.join(phrases[:3])}")
        if style_shift:
            reasons.append("writing style differs sharply from the candidate's other answers")
        item = record_server_event(
            db,
            session,
            "AI_TEXT_PATTERN",
            "medium" if phrases and style_shift else "low",
            {
                "question_id": answer.assessment_question_id,
                "phrases": phrases[:3],
                "style_shift": bool(style_shift),
                "explanation": "; ".join(reasons).capitalize() + ".",
            },
            key=f"ai_pattern:{answer.assessment_question_id}",
        )
        if item:
            evidence.append(item)
    return evidence


def analyze_session_integrity(db: Session, session: AssessmentSession) -> list[dict]:
    """Run the report-time checks and return all server-side evidence for the session."""
    answers = list(session.answers)
    _paste_evidence(db, session, answers)
    _similarity_evidence(db, session, answers)
    _ai_pattern_evidence(db, session, answers)
    db.flush()
    rows = db.scalars(select(IntegrityEvent).where(IntegrityEvent.session_id == session.id)).all()
    evidence = []
    for row in rows:
        details = dict(row.details_json or {})
        if details.get("source") != "server_analysis":
            continue
        details.pop("dedupe_key", None)
        details.pop("source", None)
        evidence.append({"type": row.event_type, "severity": row.severity, **details})
    return evidence
