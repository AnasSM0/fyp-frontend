"""Smart recommendation feed (proposal: "The engine automatically suggests 'Top
Matches' to companies based on their previous hiring preferences and saved
search criteria").

Signals, strongest first:
1. Saved searches (explicit criteria).
2. Hiring preferences on the company profile (preferred roles and skills).
3. The recruiter's recent searches (implicit preference).

Each signal is a natural-language query ranked with the same semantic vector
path as recruiter search. A candidate's best signal match is blended with
their verified score. Candidates the recruiter already shortlisted or invited
are left out, since the feed is for discovering new people.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.services.identity_service import bid_candidate_ids
from app.models.marketplace import Invite
from app.models.profile import CompanyProfile
from app.models.semantic import RecruiterSearch, SavedSearch
from app.models.user import User
from app.schemas.recommendations import (
    RecommendationItem,
    RecommendationResponse,
    SavedSearchCreate,
    SavedSearchRead,
)
from app.services.candidate_search_service import semantic_percent_by_candidate
from app.services.recruiter_marketplace_service import (
    candidate_item,
    discoverable_profiles_with_reports,
    recruiter_active_invites,
    recruiter_shortlisted_ids,
)
from app.services.skill_tags_service import verified_skill_names

MAX_SAVED_SEARCHES = 20
SIGNAL_WEIGHTS = {"saved_search": 1.0, "preferences": 1.0, "recent_search": 0.8}


@dataclass
class Signal:
    kind: str
    label: str
    query: str


# --- saved searches ----------------------------------------------------------

def list_saved_searches(db: Session, recruiter: User) -> list[SavedSearchRead]:
    rows = db.scalars(
        select(SavedSearch).where(SavedSearch.recruiter_id == recruiter.id).order_by(desc(SavedSearch.created_at))
    ).all()
    return [SavedSearchRead.model_validate(row) for row in rows]


def create_saved_search(db: Session, recruiter: User, payload: SavedSearchCreate) -> SavedSearchRead:
    count = len(db.scalars(select(SavedSearch.id).where(SavedSearch.recruiter_id == recruiter.id)).all())
    if count >= MAX_SAVED_SEARCHES:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Up to {MAX_SAVED_SEARCHES} saved searches")
    row = SavedSearch(
        recruiter_id=recruiter.id,
        name=payload.name.strip() or payload.query.strip()[:60],
        query=payload.query.strip(),
        filters_json=payload.filters,
        alerts_enabled=payload.alerts_enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return SavedSearchRead.model_validate(row)


def delete_saved_search(db: Session, recruiter: User, saved_search_id: str) -> None:
    row = db.get(SavedSearch, saved_search_id)
    if row is None or row.recruiter_id != recruiter.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved search not found")
    db.delete(row)
    db.commit()


# --- recommendations ---------------------------------------------------------

def recruiter_signals(db: Session, recruiter: User) -> list[Signal]:
    signals = [
        Signal("saved_search", f"your saved search “{row.name}”", row.query)
        for row in db.scalars(
            select(SavedSearch).where(SavedSearch.recruiter_id == recruiter.id).order_by(desc(SavedSearch.created_at))
        ).all()
    ]
    company = db.scalar(select(CompanyProfile).where(CompanyProfile.user_id == recruiter.id))
    if company is not None and (company.preferred_roles or company.preferred_skills):
        query = " ".join(
            part
            for part in [
                " or ".join(company.preferred_roles or []),
                ("skilled in " + ", ".join(company.preferred_skills)) if company.preferred_skills else "",
            ]
            if part
        )
        signals.append(Signal("preferences", "your hiring preferences", query))
    seen = {signal.query.lower() for signal in signals}
    for row in db.scalars(
        select(RecruiterSearch).where(RecruiterSearch.recruiter_id == recruiter.id).order_by(desc(RecruiterSearch.created_at)).limit(25)
    ).all():
        key = row.query.strip().lower()
        if key and key not in seen:
            seen.add(key)
            signals.append(Signal("recent_search", f"your recent search “{row.query.strip()[:60]}”", row.query))
        if sum(1 for signal in signals if signal.kind == "recent_search") >= 5:
            break
    return signals


def recommendations(db: Session, recruiter: User, *, limit: int = 6) -> RecommendationResponse:
    company = db.scalar(select(CompanyProfile).where(CompanyProfile.user_id == recruiter.id))
    min_score = company.min_verified_score if company is not None else None
    shortlisted = recruiter_shortlisted_ids(db, recruiter)
    contacted = set(db.scalars(select(Invite.candidate_id).where(Invite.recruiter_id == recruiter.id)).all())
    active_invites = recruiter_active_invites(db, recruiter)
    pool = [
        (profile, report)
        for profile, report in discoverable_profiles_with_reports(db, recruiter)
        if profile.id not in shortlisted
        and profile.id not in contacted
        and (min_score is None or report.verified_score >= min_score)
    ]
    signals = recruiter_signals(db, recruiter)

    best: dict[str, tuple[float, Signal]] = {}
    for signal in signals:
        scores, _ = semantic_percent_by_candidate(db, signal.query)
        weight = SIGNAL_WEIGHTS[signal.kind]
        for candidate_id, semantic in scores.items():
            weighted = semantic * weight
            if candidate_id not in best or weighted > best[candidate_id][0]:
                best[candidate_id] = (weighted, signal)

    preferred_skills = {skill.lower() for skill in (company.preferred_skills if company else []) or []}
    ranked = []
    for profile, report in pool:
        semantic, signal = best.get(profile.id, (None, None))
        skills = {item.lower() for item in [*(profile.skills or []), *verified_skill_names(profile.verified_skills)]}
        skill_bonus = min(10, 5 * len(preferred_skills & skills))
        if semantic is None:
            score = 0.6 * report.verified_score + skill_bonus
            reason = "Top verified candidate" if not signals else "Strong verified score"
        else:
            score = 0.75 * semantic + 0.25 * report.verified_score + skill_bonus
            reason = f"Matches {signal.label}"
        ranked.append((round(min(100, score), 2), reason, profile, report))
    ranked.sort(key=lambda item: (item[0], item[3].verified_score), reverse=True)

    items = [
        RecommendationItem(
            reason=reason,
            candidate=candidate_item(
                profile,
                report,
                recruiter=recruiter,
                shortlisted_ids=shortlisted,
                active_invites=active_invites,
                match_percent=score,
                matched_skills=sorted(preferred_skills & {s.lower() for s in profile.skills or []}),
                revealed_ids=contacted,
            ),
        )
        for score, reason, profile, report in ranked[: max(1, min(limit, 24))]
    ]
    return RecommendationResponse(
        signals=[f"{signal.kind}: {signal.query}" for signal in signals],
        personalized=bool(signals),
        items=items,
    )
