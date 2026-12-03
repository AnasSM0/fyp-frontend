from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_candidate, require_recruiter
from app.db.session import get_db
from app.models.user import User
from app.schemas.leaderboard import CandidateRankResponse, LeaderboardResponse
from app.services.leaderboard_service import candidate_rank, leaderboard

recruiter_router = APIRouter(prefix="/api/v1/recruiter", tags=["leaderboard"])
candidate_router = APIRouter(prefix="/api/v1/candidate", tags=["leaderboard"])


@recruiter_router.get("/leaderboard", response_model=LeaderboardResponse)
def get_leaderboard(
    domain: str = Query(default="global", description="global, frontend, backend, full_stack, ai_ml, database, general"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> LeaderboardResponse:
    return leaderboard(db, current_user, domain=domain, page=page, page_size=page_size)


@candidate_router.get("/rank", response_model=CandidateRankResponse)
def get_my_rank(
    current_user: User = Depends(require_candidate),
    db: Session = Depends(get_db),
) -> CandidateRankResponse:
    return candidate_rank(db, current_user)
