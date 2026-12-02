from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_candidate, require_recruiter
from app.db.session import get_db
from app.models.user import User
from app.schemas.recruiter_marketplace import (
    CandidateRequestListResponse,
    RecruiterCandidateProfileResponse,
    RecruiterCandidateSearchItem,
    RecruiterCandidateSearchResponse,
    RecruiterDashboardSummary,
    RecruiterInviteCreate,
    RecruiterInviteItem,
    RecruiterInviteListResponse,
)
from app.services.recruiter_marketplace_service import (
    candidate_requests,
    create_recruiter_invite,
    dashboard_summary,
    get_recruiter_candidate_profile,
    list_recruiter_invites,
    list_shortlisted_candidates,
    remove_shortlist_candidate,
    search_recruiter_candidates,
    shortlist_candidate,
)

recruiter_router = APIRouter(prefix="/api/v1/recruiter", tags=["recruiter marketplace"])
candidate_router = APIRouter(prefix="/api/v1/candidate", tags=["candidate requests"])


@recruiter_router.get("/dashboard/summary", response_model=RecruiterDashboardSummary)
def get_recruiter_dashboard_summary(
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterDashboardSummary:
    return dashboard_summary(db, current_user)


@recruiter_router.get("/candidates/search", response_model=RecruiterCandidateSearchResponse)
def get_recruiter_candidate_search(
    q: str | None = Query(default=None, max_length=1200),
    role: str | None = Query(default=None, max_length=160),
    skills: str | None = Query(default=None, max_length=800),
    min_score: float | None = Query(default=None, ge=0, le=100),
    location: str | None = Query(default=None, max_length=160),
    availability: str | None = Query(default=None, max_length=40),
    sort: str | None = Query(default="match", pattern="^(match|score|recent)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterCandidateSearchResponse:
    return search_recruiter_candidates(
        db,
        current_user,
        q=q,
        role=role,
        skills=skills,
        min_score=min_score,
        location=location,
        availability=availability,
        sort=sort,
        page=page,
        page_size=page_size,
    )


@recruiter_router.get("/candidates/{candidate_id}", response_model=RecruiterCandidateProfileResponse)
def get_recruiter_candidate(
    candidate_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterCandidateProfileResponse:
    return get_recruiter_candidate_profile(db, current_user, candidate_id)


@recruiter_router.post("/shortlist/{candidate_id}", response_model=RecruiterCandidateSearchItem)
def create_recruiter_shortlist(
    candidate_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterCandidateSearchItem:
    return shortlist_candidate(db, current_user, candidate_id)


@recruiter_router.delete("/shortlist/{candidate_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recruiter_shortlist(
    candidate_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> Response:
    remove_shortlist_candidate(db, current_user, candidate_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@recruiter_router.get("/shortlist", response_model=RecruiterCandidateSearchResponse)
def get_recruiter_shortlist(
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterCandidateSearchResponse:
    return list_shortlisted_candidates(db, current_user)


@recruiter_router.post("/invites", response_model=RecruiterInviteItem)
def post_recruiter_invite(
    payload: RecruiterInviteCreate,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterInviteItem:
    return create_recruiter_invite(db, current_user, payload)


@recruiter_router.get("/invites", response_model=RecruiterInviteListResponse)
def get_recruiter_invites_v1(
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterInviteListResponse:
    return list_recruiter_invites(db, current_user)


@candidate_router.get("/requests", response_model=CandidateRequestListResponse)
def get_candidate_requests_v1(
    current_user: User = Depends(require_candidate),
    db: Session = Depends(get_db),
) -> CandidateRequestListResponse:
    return candidate_requests(db, current_user)


# --- bids: respond, withdraw, confirm, review, reputation ---------------------

from app.schemas.marketplace import InviteRespond  # noqa: E402
from app.schemas.recruiter_marketplace import (  # noqa: E402
    CandidateRequestItem,
    CompanyReputation,
    CompanyReviewCreate,
    CompanyReviewRead,
)
from app.services.bid_service import (  # noqa: E402
    company_reputation,
    confirm_interview,
    respond_to_bid,
    review_company,
    withdraw_bid,
)


@candidate_router.post("/requests/{invite_id}/respond", response_model=CandidateRequestItem)
def post_respond_to_bid(
    invite_id: str,
    payload: InviteRespond,
    current_user: User = Depends(require_candidate),
    db: Session = Depends(get_db),
) -> CandidateRequestItem:
    return respond_to_bid(db, current_user, invite_id, payload)


@candidate_router.post("/requests/{invite_id}/review", response_model=CompanyReviewRead, status_code=status.HTTP_201_CREATED)
def post_company_review(
    invite_id: str,
    payload: CompanyReviewCreate,
    current_user: User = Depends(require_candidate),
    db: Session = Depends(get_db),
) -> CompanyReviewRead:
    return review_company(db, current_user, invite_id, payload)


@recruiter_router.post("/invites/{invite_id}/withdraw", response_model=RecruiterInviteItem)
def post_withdraw_bid(
    invite_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterInviteItem:
    return withdraw_bid(db, current_user, invite_id)


@recruiter_router.post("/invites/{invite_id}/confirm-interview", response_model=RecruiterInviteItem)
def post_confirm_interview(
    invite_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecruiterInviteItem:
    return confirm_interview(db, current_user, invite_id)


@recruiter_router.get("/reputation", response_model=CompanyReputation)
def get_own_reputation(
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> CompanyReputation:
    return company_reputation(db, current_user.id)


from app.schemas.transcript import CandidateTranscriptResponse  # noqa: E402
from app.services.transcript_service import candidate_transcript  # noqa: E402


@recruiter_router.get("/candidates/{candidate_id}/transcript", response_model=CandidateTranscriptResponse)
def get_candidate_transcript(
    candidate_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> CandidateTranscriptResponse:
    return candidate_transcript(db, current_user, candidate_id)


from app.services.recruiter_analytics_service import recruiter_analytics  # noqa: E402


@recruiter_router.get("/analytics")
def get_recruiter_analytics(
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> dict:
    return recruiter_analytics(db, current_user)
