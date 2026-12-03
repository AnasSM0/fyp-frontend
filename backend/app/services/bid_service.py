"""Reverse-marketplace bids on the v1 API (proposal §4): bid terms, candidate
accept/decline, recruiter withdraw, interview confirmation, company reviews and
company reputation (response rate, response time, rating)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from statistics import median

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.marketplace import CompanyReview, Invite
from app.models.user import User
from app.schemas.marketplace import InviteRespond
from app.schemas.recruiter_marketplace import (
    CandidateRequestItem,
    CompanyReputation,
    CompanyReviewCreate,
    CompanyReviewRead,
    RecruiterInviteItem,
)
from app.services import marketplace_service
from app.services.notification_service import notify

REPUTATION_WINDOW_DAYS = 90


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def company_reputation(db: Session, recruiter_id: str) -> CompanyReputation:
    """Response rate = accepted bids the company followed up (confirmed the
    interview) / accepted bids, over the last 90 days. Response time = median
    hours from the candidate's acceptance to the company's confirmation."""
    since = datetime.now(timezone.utc) - timedelta(days=REPUTATION_WINDOW_DAYS)
    invites = db.scalars(select(Invite).where(Invite.recruiter_id == recruiter_id)).all()
    recent = [invite for invite in invites if (_aware(invite.created_at) or since) >= since]
    accepted = [invite for invite in recent if invite.status == "accepted"]
    confirmed = [invite for invite in accepted if invite.interview_confirmed_at is not None]
    hours = [
        (_aware(invite.interview_confirmed_at) - _aware(invite.responded_at)).total_seconds() / 3600
        for invite in confirmed
        if invite.responded_at is not None
    ]
    reviews = db.scalars(select(CompanyReview).where(CompanyReview.recruiter_id == recruiter_id)).all()
    return CompanyReputation(
        bids_last_90_days=len(recent),
        accepted_bids=len(accepted),
        response_rate=round(100 * len(confirmed) / len(accepted), 1) if accepted else None,
        median_response_hours=round(median(hours), 1) if hours else None,
        average_rating=round(sum(review.rating for review in reviews) / len(reviews), 2) if reviews else None,
        review_count=len(reviews),
    )


def candidate_request_item(db: Session, invite: Invite, reputation_cache: dict[str, CompanyReputation] | None = None) -> CandidateRequestItem:
    from app.schemas.recruiter_marketplace import CandidateRequestCompany

    cache = reputation_cache if reputation_cache is not None else {}
    if invite.recruiter_id not in cache:
        cache[invite.recruiter_id] = company_reputation(db, invite.recruiter_id)
    company = invite.company
    review = db.scalar(select(CompanyReview).where(CompanyReview.invite_id == invite.id))
    return CandidateRequestItem(
        id=invite.id,
        recruiter_id=invite.recruiter_id,
        company=CandidateRequestCompany(
            company_name=company.company_name if company else "Recruiter",
            recruiter_name=company.recruiter_name if company else invite.recruiter.email,
            industry=company.industry if company else None,
        ),
        role_title=invite.role_title,
        message=invite.message,
        interview_mode=invite.opportunity_type,
        status=invite.status,
        created_at=invite.created_at,
        updated_at=invite.updated_at,
        salary_min=invite.salary_min,
        salary_max=invite.salary_max,
        currency=invite.currency,
        salary_range=invite.salary_range,
        perks=list(invite.perks or []),
        interview_window=invite.interview_window,
        response_message=invite.response_message,
        responded_at=invite.responded_at,
        interview_confirmed_at=invite.interview_confirmed_at,
        company_reputation=cache[invite.recruiter_id],
        can_review=invite.status == "accepted" and review is None,
        my_review=CompanyReviewRead.model_validate(review) if review else None,
    )


def respond_to_bid(db: Session, candidate: User, invite_id: str, payload: InviteRespond) -> CandidateRequestItem:
    marketplace_service.respond_to_invite(db, candidate, invite_id, payload)
    invite = db.get(Invite, invite_id)
    return candidate_request_item(db, invite)


def withdraw_bid(db: Session, recruiter: User, invite_id: str) -> RecruiterInviteItem:
    from app.services.recruiter_marketplace_service import invite_item

    marketplace_service.withdraw_invite(db, recruiter, invite_id)
    return invite_item(db, db.get(Invite, invite_id))


def confirm_interview(db: Session, recruiter: User, invite_id: str) -> RecruiterInviteItem:
    from app.services.recruiter_marketplace_service import invite_item

    invite = marketplace_service.recruiter_invite_by_id(db, recruiter, invite_id)
    if invite.status != "accepted":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only accepted bids can be confirmed")
    if invite.interview_confirmed_at is None:
        invite.interview_confirmed_at = datetime.now(timezone.utc)
        company = invite.company
        notify(
            db,
            user_id=invite.candidate.user_id,
            type="interview_confirmed",
            title="Interview confirmed",
            body=f"{company.company_name if company else 'The company'} confirmed your {invite.role_title} interview.",
            entity_type="invite",
            entity_id=invite.id,
            link="/dashboard/student/requests",
        )
        db.commit()
        db.refresh(invite)
    return invite_item(db, invite)


def review_company(db: Session, candidate: User, invite_id: str, payload: CompanyReviewCreate) -> CompanyReviewRead:
    invite = marketplace_service.candidate_invite_by_id(db, candidate, invite_id)
    if invite.status != "accepted":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You can review a company after accepting its bid")
    if db.scalar(select(CompanyReview).where(CompanyReview.invite_id == invite.id)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You already reviewed this bid")
    review = CompanyReview(
        invite_id=invite.id,
        recruiter_id=invite.recruiter_id,
        candidate_id=invite.candidate_id,
        rating=payload.rating,
        comment=(payload.comment or "").strip() or None,
    )
    db.add(review)
    db.commit()
    db.refresh(review)
    return CompanyReviewRead.model_validate(review)
