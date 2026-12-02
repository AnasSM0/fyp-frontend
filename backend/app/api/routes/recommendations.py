from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_recruiter
from app.db.session import get_db
from app.models.user import User
from app.schemas.recommendations import RecommendationResponse, SavedSearchCreate, SavedSearchRead
from app.services.recommendation_service import (
    create_saved_search,
    delete_saved_search,
    list_saved_searches,
    recommendations,
)

router = APIRouter(prefix="/api/v1/recruiter", tags=["recommendations"])


@router.get("/recommendations", response_model=RecommendationResponse)
def get_recommendations(
    limit: int = Query(default=6, ge=1, le=24),
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> RecommendationResponse:
    return recommendations(db, current_user, limit=limit)


@router.get("/saved-searches", response_model=list[SavedSearchRead])
def get_saved_searches(current_user: User = Depends(require_recruiter), db: Session = Depends(get_db)) -> list[SavedSearchRead]:
    return list_saved_searches(db, current_user)


@router.post("/saved-searches", response_model=SavedSearchRead, status_code=status.HTTP_201_CREATED)
def post_saved_search(
    payload: SavedSearchCreate,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> SavedSearchRead:
    return create_saved_search(db, current_user, payload)


@router.delete("/saved-searches/{saved_search_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_saved_search(
    saved_search_id: str,
    current_user: User = Depends(require_recruiter),
    db: Session = Depends(get_db),
) -> Response:
    delete_saved_search(db, current_user, saved_search_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
