"""Recruiter analytics from real activity (replaces the hard-coded page)."""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.marketplace import Invite, SavedCandidate
from app.models.semantic import RecruiterSearch, SavedSearch
from app.models.user import User
from app.services.bid_service import company_reputation
from app.services.recruiter_marketplace_service import latest_reports_by_candidate


def recruiter_analytics(db: Session, recruiter: User) -> dict:
    invites = db.scalars(select(Invite).where(Invite.recruiter_id == recruiter.id)).all()
    by_status = Counter(invite.status for invite in invites)
    answered = by_status["accepted"] + by_status["declined"]
    since = datetime.now(timezone.utc) - timedelta(days=30)
    searches = db.scalars(select(RecruiterSearch).where(RecruiterSearch.recruiter_id == recruiter.id)).all()
    recent = [row for row in searches if (row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=timezone.utc)) >= since]
    shortlisted = db.scalars(select(SavedCandidate.candidate_id).where(SavedCandidate.recruiter_id == recruiter.id)).all()
    reports = latest_reports_by_candidate(db)
    shortlist_scores = [reports[candidate_id].verified_score for candidate_id in shortlisted if candidate_id in reports]
    terms = Counter(
        word
        for row in searches
        for word in row.query.lower().split()
        if len(word) > 3 and word not in {"with", "that", "have", "need", "someone", "student", "engineer", "developer"}
    )
    return {
        "bids_sent": len(invites),
        "bids_by_status": {status: by_status[status] for status in ("pending", "accepted", "declined", "withdrawn")},
        "acceptance_rate": round(100 * by_status["accepted"] / answered, 1) if answered else None,
        "interviews_confirmed": sum(1 for invite in invites if invite.interview_confirmed_at is not None),
        "searches_last_30_days": len(recent),
        "saved_searches": len(db.scalars(select(SavedSearch.id).where(SavedSearch.recruiter_id == recruiter.id)).all()),
        "shortlisted": len(shortlisted),
        "avg_verified_score_shortlisted": round(sum(shortlist_scores) / len(shortlist_scores), 1) if shortlist_scores else None,
        "top_search_terms": [term for term, _ in terms.most_common(8)],
        "reputation": company_reputation(db, recruiter.id).model_dump(),
    }
