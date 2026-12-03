from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.notifications import NotificationListResponse, NotificationRead, UnreadCount
from app.services.notification_service import list_notifications, mark_all_read, mark_read, unread_count

router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


@router.get("", response_model=NotificationListResponse)
def get_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationListResponse:
    return list_notifications(db, current_user, unread_only=unread_only, limit=limit)


@router.get("/unread-count", response_model=UnreadCount)
def get_unread_count(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> UnreadCount:
    return UnreadCount(unread_count=unread_count(db, current_user))


@router.post("/{notification_id}/read", response_model=NotificationRead)
def post_read(notification_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> NotificationRead:
    return mark_read(db, current_user, notification_id)


@router.post("/read-all", response_model=UnreadCount)
def post_read_all(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> UnreadCount:
    mark_all_read(db, current_user)
    return UnreadCount(unread_count=0)
