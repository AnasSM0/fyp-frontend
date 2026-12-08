"""Global and domain leaderboards (proposal: "Students are ranked globally and
within specific domains ... to help companies find niche experts" and
"Dynamic Rank Recalculation").

Ranks are computed on read from each candidate's latest published, visible
report, so a retake, a GPA change (which re-scores reports) or a visibility
change moves the rank immediately; there is no stored rank to go stale.

Ties break deterministically: verified score, then AI assessment score, then
the earlier report (first to reach the score), then report id.
"""

from __future__ import annotations

from app.services.identity_service import bid_candidate_ids, display_name, display_text
from app.models.evaluation import EvaluationReport
from app.models.profile import CandidateProfile
from app.models.user import User
from app.schemas.leaderboard import (
    CandidateRankResponse,
    LeaderboardEntry,
    LeaderboardResponse,
)
from app.services.assessment_service import normalize_profile_role
from app.services.recruiter_marketplace_service import (
    discoverable_profiles_with_reports,
    report_graded_offline,
    report_is_sample,
    recruiter_active_invites,
    recruiter_shortlisted_ids,
)
from app.services.skill_tags_service import verified_skill_names
from sqlalchemy import select
from sqlalchemy.orm import Session

DOMAINS: dict[str, str] = {
    "global": "All roles",
    "frontend": "Frontend",
    "backend": "Backend",
    "full_stack": "Full Stack",
    "ai_ml": "AI / ML",
    "database": "Database",
    "general": "General Software",
}


def report_sort_key(report: EvaluationReport):
    created = report.created_at.timestamp() if report.created_at else 0
    return (-round(report.verified_score or 0, 2), -round(report.ai_test_score or 0, 2), created, report.id)


def _sort_key(entry: tuple[CandidateProfile, EvaluationReport, str]):
    return report_sort_key(entry[1])


def ranked_entries(
    db: Session, domain: str = "global", viewer: User | None = None
) -> list[tuple[CandidateProfile, EvaluationReport, str]]:
    entries = [
        (profile, report, normalize_profile_role(profile))
        for profile, report in discoverable_profiles_with_reports(db, viewer)
    ]
    if domain != "global":
        entries = [entry for entry in entries if entry[2] == domain]
    return sorted(entries, key=_sort_key)


def normalize_domain(domain: str | None) -> str:
    key = (domain or "global").strip().lower()
    return key if key in DOMAINS else "global"


def leaderboard(
    db: Session,
    recruiter: User,
    *,
    domain: str | None = "global",
    page: int = 1,
    page_size: int = 20,
) -> LeaderboardResponse:
    domain_key = normalize_domain(domain)
    entries = ranked_entries(db, domain_key, recruiter)
    safe_page = max(1, page)
    safe_size = min(100, max(1, page_size))
    start = (safe_page - 1) * safe_size
    shortlisted = recruiter_shortlisted_ids(db, recruiter)
    invites = recruiter_active_invites(db, recruiter)
    revealed = bid_candidate_ids(db, recruiter.id)
    items = []
    for offset, (profile, report, role_key) in enumerate(entries[start : start + safe_size]):
        invite = invites.get(profile.id)
        items.append(
            LeaderboardEntry(
                rank=start + offset + 1,
                candidate_id=profile.id,
                full_name=display_name(profile, revealed),
                target_role=profile.target_role,
                domain=role_key,
                domain_label=DOMAINS.get(role_key, role_key),
                verified_score=round(report.verified_score, 2),
                ai_test_score=round(report.ai_test_score, 2),
                integrity_score=round(report.integrity_score, 2),
                top_skills=verified_skill_names(profile.verified_skills)[:4] or (profile.skills or [])[:4],
                summary=display_text(report.recruiter_summary, profile, revealed),
                is_shortlisted=profile.id in shortlisted,
                invite_status=invite.status if invite else None,
                graded_offline=report_graded_offline(report),
                is_sample=report_is_sample(report),
            )
        )
    return LeaderboardResponse(
        domain=domain_key,
        domain_label=DOMAINS[domain_key],
        domains=DOMAINS,
        total=len(entries),
        page=safe_page,
        page_size=safe_size,
        items=items,
    )


def candidate_rank(db: Session, user: User) -> CandidateRankResponse:
    profile = db.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id))
    if profile is None:
        return CandidateRankResponse(published=False)
    global_entries = ranked_entries(db, "global")
    position = next((index for index, entry in enumerate(global_entries) if entry[0].id == profile.id), None)
    if position is None:
        return CandidateRankResponse(published=False)
    domain_key = global_entries[position][2]
    domain_entries = [entry for entry in global_entries if entry[2] == domain_key]
    domain_position = next(index for index, entry in enumerate(domain_entries) if entry[0].id == profile.id)
    total = len(global_entries)
    return CandidateRankResponse(
        published=True,
        global_rank=position + 1,
        global_total=total,
        domain=domain_key,
        domain_label=DOMAINS.get(domain_key, domain_key),
        domain_rank=domain_position + 1,
        domain_total=len(domain_entries),
        percentile=round(100 * (total - position) / total, 1),
        verified_score=round(global_entries[position][1].verified_score, 2),
    )
