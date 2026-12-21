"""In-app notifications with read state (proposal: "Notification Service ...
real-time alerts to students when they receive a bid and to companies when a
top-ranked candidate enters the market"). The UI polls the unread count."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select, update
from sqlalchemy.orm import Session

from app.models.marketplace import Notification
from app.models.user import User
from app.schemas.notifications import NotificationListResponse, NotificationRead

# A newly published candidate alerts recruiters whose saved search matches at
# least this well (calibrated semantic percent, see candidate_search_service).
NEW_CANDIDATE_ALERT_THRESHOLD = 55.0


def notify(
    db: Session,
    *,
    user_id: str,
    type: str,
    title: str,
    body: str = "",
    entity_type: str | None = None,
    entity_id: str | None = None,
    link: str | None = None,
) -> Notification:
    row = Notification(
        user_id=user_id,
        type=type,
        title=title[:200],
        body=body,
        entity_type=entity_type,
        entity_id=entity_id,
        link=link,
    )
    db.add(row)
    return row


def list_notifications(db: Session, user: User, *, unread_only: bool = False, limit: int = 30) -> NotificationListResponse:
    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    rows = db.scalars(query.order_by(desc(Notification.created_at)).limit(min(100, max(1, limit)))).all()
    return NotificationListResponse(items=[NotificationRead.model_validate(row) for row in rows], unread_count=unread_count(db, user))


def unread_count(db: Session, user: User) -> int:
    return int(
        db.scalar(select(func.count()).select_from(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)))
        or 0
    )


def mark_read(db: Session, user: User, notification_id: str) -> NotificationRead:
    row = db.get(Notification, notification_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    if row.read_at is None:
        row.read_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(row)
    return NotificationRead.model_validate(row)


def mark_all_read(db: Session, user: User) -> int:
    result = db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(timezone.utc))
    )
    db.commit()
    return result.rowcount or 0


def alert_recruiters_for_new_candidate(db: Session, candidate_id: str, target_role: str | None) -> int:
    """Notify recruiters whose alert-enabled saved search matches a newly published candidate."""
    from app.models.semantic import SavedSearch
    from app.services.candidate_search_service import semantic_percent_by_candidate

    from app.models.profile import CandidateProfile
    from app.models.user import User
    from app.services.booth_service import visible_to_viewer
    from app.services.marketplace_service import latest_published_report

    candidate =db.get(CandidateProfile, candidate_id)
    candidate_user = candidate.user if candidate is not None else None
    candidate_report = latest_published_report(db, candidate_id)
    searches = db.scalars(select(SavedSearch).where(SavedSearch.alerts_enabled.is_(True))).all()
    sent = 0
    alerted: set[str] = set()
    for search in searches:
        if search.recruiter_id in alerted:
            continue
        if not visible_to_viewer(db.get(User, search.recruiter_id), candidate_user, candidate_report):
            continue
        scores, _ = semantic_percent_by_candidate(db, search.query)
        if scores.get(candidate_id, 0) < NEW_CANDIDATE_ALERT_THRESHOLD:
            continue
        notify(
            db,
            user_id=search.recruiter_id,
            type="new_candidate_match",
            title="New verified candidate matches your saved search",
            body=f"A newly published {target_role or 'candidate'} matches “{search.name}”.",
            entity_type="candidate",
            entity_id=candidate_id,
            link=f"/dashboard/company/candidate?candidateId={candidate_id}",
        )
        alerted.add(search.recruiter_id)
        sent += 1
    return sent
