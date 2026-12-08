"""Pre-bid anonymity (proposal: "students can choose to hide their name, gender,
and photo until a company makes a verified bid").

Profiles have no gender or photo fields, so anonymity covers the name and the
identifying links (LinkedIn, portfolio, resume). A recruiter sees the identity
once they have sent this candidate a bid; it stays visible to that recruiter
afterwards, even if the bid is withdrawn (they have already seen it).
Enforced server-side in every recruiter-facing serializer.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.marketplace import Invite
from app.models.profile import CandidateProfile
from app.services.candidate_embedding_service import scrub_candidate_name


def anonymous_label(profile: CandidateProfile) -> str:
    return f"Candidate #{profile.id.replace('-', '')[:6].upper()}"


def bid_candidate_ids(db: Session, recruiter_id: str | None) -> set[str]:
    if not recruiter_id:
        return set()
    return set(db.scalars(select(Invite.candidate_id).where(Invite.recruiter_id == recruiter_id)).all())


def bid_on_candidate_ids(db: Session, candidate_ids: list[str]) -> set[str]:
    """Which of these candidates have had a bid from any recruiter."""
    if not candidate_ids:
        return set()
    return set(db.scalars(select(Invite.candidate_id).where(Invite.candidate_id.in_(candidate_ids))).all())


def identity_visible(profile: CandidateProfile, revealed_ids: set[str]) -> bool:
    return not getattr(profile, "anonymous_until_bid", False) or profile.id in revealed_ids


def display_name(profile: CandidateProfile, revealed_ids: set[str]) -> str | None:
    return profile.full_name if identity_visible(profile, revealed_ids) else anonymous_label(profile)


def display_text(text: str | None, profile: CandidateProfile, revealed_ids: set[str]) -> str | None:
    """Scrub the name out of free text (AI summaries) for anonymous profiles."""
    if text is None or identity_visible(profile, revealed_ids):
        return text
    return scrub_candidate_name(text, profile.full_name)
