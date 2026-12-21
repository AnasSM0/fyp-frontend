from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import (
    AdminActivityList,
    AdminAssessmentList,
    AdminOverview,
    AdminRankingList,
    AdminSearchList,
    AdminUserList,
    AdminUserRow,
    AdminUserStatusUpdate,
)
from app.services import admin_service

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


@router.get("/overview", response_model=AdminOverview)
def get_overview(
    _: User = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminOverview:
    return admin_service.overview(db)


@router.get("/users", response_model=AdminUserList)
def get_users(
    role: Literal["candidate", "recruiter", "admin"] | None = None,
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminUserList:
    return admin_service.list_users(db, role=role, q=q, limit=limit, offset=offset)


@router.patch("/users/{user_id}/status", response_model=AdminUserRow)
def update_user_status(
    user_id: str,
    payload: AdminUserStatusUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminUserRow:
    return admin_service.set_user_status(
        db, admin=admin, user_id=user_id, is_active=payload.is_active, reason=payload.reason
    )


@router.get("/assessments", response_model=AdminAssessmentList)
def get_assessments(
    limit: int = Query(default=100, ge=1, le=500),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminAssessmentList:
    return admin_service.list_assessments(db, limit=limit)


@router.get("/rankings", response_model=AdminRankingList)
def get_rankings(
    limit: int = Query(default=100, ge=1, le=500),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminRankingList:
    return admin_service.list_rankings(db, limit=limit)


@router.get("/searches", response_model=AdminSearchList)
def get_searches(
    limit: int = Query(default=100, ge=1, le=500),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminSearchList:
    return admin_service.list_searches(db, limit=limit)


@router.get("/activity", response_model=AdminActivityList)
def get_activity(
    admin_only: bool = False,
    event_type: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=100, ge=1, le=500),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminActivityList:
    return admin_service.list_activity(
        db, admin_only=admin_only, event_type=event_type, limit=limit
    )
