from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.routes.auth import token_for_user
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.auth import TokenResponse
from app.schemas.booth import BoothBoardResponse, BoothGuestRequest, BoothUsageResponse
from app.services import ai_usage_service, booth_service

router = APIRouter(prefix="/booth", tags=["booth"])


def require_booth_mode() -> None:
    if not get_settings().booth_mode:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")


@router.post("/guest", response_model=TokenResponse, dependencies=[Depends(require_booth_mode)])
def create_guest(payload: BoothGuestRequest, db: Session = Depends(get_db)) -> TokenResponse:
    return token_for_user(booth_service.create_or_get_booth_guest(db, payload))


@router.get("/board", response_model=BoothBoardResponse, dependencies=[Depends(require_booth_mode)])
def booth_board(db: Session = Depends(get_db)) -> BoothBoardResponse:
    # No auth: the backend listens on 127.0.0.1 only at the booth.
    return booth_service.booth_board(db)


@router.get("/usage", response_model=BoothUsageResponse, dependencies=[Depends(require_booth_mode)])
def booth_usage(db: Session = Depends(get_db)) -> BoothUsageResponse:
    return ai_usage_service.booth_usage_summary(db)
