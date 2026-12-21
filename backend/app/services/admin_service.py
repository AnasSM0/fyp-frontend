"""Read-only monitoring views and audited user management for administrators (SRS 4.7)."""

from fastapi import HTTPException, status
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.ai_usage import AIUsageEvent
from app.models.assessment import AssessmentSession
from app.models.evaluation import EvaluationReport
from app.models.marketplace import ActivityEvent, Invite
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.semantic import RecruiterSearch
from app.models.user import User
from app.schemas.admin import (
    AdminActivityList,
    AdminActivityRow,
    AdminAssessmentList,
    AdminAssessmentRow,
    AdminOverview,
    AdminRankingList,
    AdminRankingRow,
    AdminSearchList,
    AdminSearchRow,
    AdminUserList,
    AdminUserRow,
)
from app.services.activity_service import create_activity

ROLES = ("candidate", "recruiter", "admin")


def _grouped_counts(db: Session, column) -> dict[str, int]:
    rows = db.execute(select(column, func.count()).group_by(column)).all()
    return {str(key): int(count) for key, count in rows}


def overview(db: Session) -> AdminOverview:
    users = {role: 0 for role in ROLES}
    users.update(_grouped_counts(db, User.role))
    active = db.scalar(select(func.count()).select_from(User).where(User.is_active.is_(True))) or 0
    total_users = db.scalar(select(func.count()).select_from(User)) or 0
    reports_total = db.scalar(select(func.count()).select_from(EvaluationReport)) or 0
    reports_published = (
        db.scalar(
            select(func.count())
            .select_from(EvaluationReport)
            .where(EvaluationReport.published.is_(True))
        )
        or 0
    )
    average = db.scalar(select(func.avg(EvaluationReport.verified_score)))
    ai_total = db.scalar(select(func.count()).select_from(AIUsageEvent)) or 0
    ai_failed = (
        db.scalar(
            select(func.count()).select_from(AIUsageEvent).where(AIUsageEvent.success.is_(False))
        )
        or 0
    )
    return AdminOverview(
        users=users,
        active_users=int(active),
        disabled_users=int(total_users - active),
        assessments=_grouped_counts(db, AssessmentSession.status),
        reports_total=int(reports_total),
        reports_published=int(reports_published),
        average_verified_score=round(float(average), 1) if average is not None else None,
        searches_total=int(db.scalar(select(func.count()).select_from(RecruiterSearch)) or 0),
        invites=_grouped_counts(db, Invite.status),
        ai_calls_total=int(ai_total),
        ai_calls_failed=int(ai_failed),
    )


def _display_name(user: User) -> str | None:
    if user.candidate_profile is not None and user.candidate_profile.full_name:
        return user.candidate_profile.full_name
    if user.company_profile is not None and user.company_profile.company_name:
        return user.company_profile.company_name
    return None


def list_users(
    db: Session, *, role: str | None, q: str | None, limit: int, offset: int
) -> AdminUserList:
    stmt = select(User)
    if role:
        stmt = stmt.where(User.role == role)
    if q:
        stmt = stmt.where(User.email.ilike(f"%{q.strip().lower()}%"))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(desc(User.created_at), User.email).limit(limit).offset(offset))
    items = [
        AdminUserRow(
            id=user.id,
            email=user.email,
            role=user.role,
            is_active=user.is_active,
            is_booth_guest=user.is_booth_guest,
            display_name=_display_name(user),
            created_at=user.created_at,
        )
        for user in rows
    ]
    return AdminUserList(items=items, total=int(total))


def set_user_status(
    db: Session, *, admin: User, user_id: str, is_active: bool, reason: str | None
) -> AdminUserRow:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Administrator accounts cannot be disabled from the dashboard",
        )
    if user.is_active != is_active:
        user.is_active = is_active
        verb = "enabled" if is_active else "disabled"
        create_activity(
            db,
            user_id=user.id,
            actor_user_id=admin.id,
            event_type=f"admin.user_{verb}",
            title=f"Account {verb} by administrator",
            description=reason or f"Account {verb} by {admin.email}",
            entity_type="user",
            entity_id=user.id,
            metadata={"admin_email": admin.email, "reason": reason},
        )
        db.commit()
        db.refresh(user)
    return AdminUserRow(
        id=user.id,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        is_booth_guest=user.is_booth_guest,
        display_name=_display_name(user),
        created_at=user.created_at,
    )


def list_assessments(db: Session, *, limit: int) -> AdminAssessmentList:
    stmt = (
        select(AssessmentSession, CandidateProfile, User, EvaluationReport)
        .join(CandidateProfile, AssessmentSession.candidate_id == CandidateProfile.id)
        .join(User, CandidateProfile.user_id == User.id)
        .outerjoin(EvaluationReport, EvaluationReport.session_id == AssessmentSession.id)
        .order_by(desc(AssessmentSession.created_at))
        .limit(limit)
    )
    items = [
        AdminAssessmentRow(
            id=session.id,
            candidate_name=profile.full_name,
            candidate_email=user.email,
            target_role=session.target_role,
            status=session.status,
            total_questions=session.total_questions,
            started_at=session.started_at,
            finished_at=session.finished_at,
            verified_score=report.verified_score if report is not None else None,
            published=bool(report.published) if report is not None else False,
        )
        for session, profile, user, report in db.execute(stmt).all()
    ]
    return AdminAssessmentList(items=items)


def list_rankings(db: Session, *, limit: int) -> AdminRankingList:
    stmt = (
        select(EvaluationReport, CandidateProfile, User)
        .join(CandidateProfile, EvaluationReport.candidate_id == CandidateProfile.id)
        .join(User, CandidateProfile.user_id == User.id)
        .order_by(desc(EvaluationReport.verified_score), desc(EvaluationReport.created_at))
        .limit(limit)
    )
    items = [
        AdminRankingRow(
            rank=index,
            report_id=report.id,
            candidate_name=profile.full_name,
            candidate_email=user.email,
            target_role=profile.target_role,
            ai_test_score=report.ai_test_score,
            academic_score=report.academic_score,
            integrity_score=report.integrity_score,
            verified_score=report.verified_score,
            published=report.published,
            created_at=report.created_at,
        )
        for index, (report, profile, user) in enumerate(db.execute(stmt).all(), start=1)
    ]
    return AdminRankingList(items=items)


def list_searches(db: Session, *, limit: int) -> AdminSearchList:
    stmt = (
        select(RecruiterSearch, User)
        .outerjoin(User, RecruiterSearch.recruiter_id == User.id)
        .order_by(desc(RecruiterSearch.created_at))
        .limit(limit)
    )
    items = [
        AdminSearchRow(
            id=search.id,
            recruiter_email=user.email if user is not None else None,
            query=search.query,
            filters=search.filters_json or {},
            result_count=search.result_count,
            fallback_mode_used=search.fallback_mode_used,
            model=search.model,
            created_at=search.created_at,
        )
        for search, user in db.execute(stmt).all()
    ]
    return AdminSearchList(items=items)


def list_activity(db: Session, *, admin_only: bool, event_type: str | None, limit: int) -> AdminActivityList:
    owner = aliased(User)
    actor = aliased(User)
    stmt = (
        select(ActivityEvent, owner.email, actor.email)
        .outerjoin(owner, ActivityEvent.user_id == owner.id)
        .outerjoin(actor, ActivityEvent.actor_user_id == actor.id)
    )
    if admin_only:
        stmt = stmt.where(ActivityEvent.event_type.like("admin.%"))
    if event_type:
        stmt = stmt.where(
            or_(ActivityEvent.event_type == event_type, ActivityEvent.event_type.like(f"{event_type}.%"))
        )
    stmt = stmt.order_by(desc(ActivityEvent.created_at), desc(ActivityEvent.id)).limit(limit)
    items = [
        AdminActivityRow(
            id=event.id,
            event_type=event.event_type,
            title=event.title,
            description=event.description,
            user_email=user_email,
            actor_email=actor_email,
            entity_type=event.entity_type,
            entity_id=event.entity_id,
            created_at=event.created_at,
        )
        for event, user_email, actor_email in db.execute(stmt).all()
    ]
    return AdminActivityList(items=items)
