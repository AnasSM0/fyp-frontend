from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.user import UserRole


class AdminOverview(BaseModel):
    users: dict[str, int]
    active_users: int
    disabled_users: int
    assessments: dict[str, int]
    reports_total: int
    reports_published: int
    average_verified_score: float | None
    searches_total: int
    invites: dict[str, int]
    ai_calls_total: int
    ai_calls_failed: int


class AdminUserRow(BaseModel):
    id: str
    email: str
    role: UserRole
    is_active: bool
    is_booth_guest: bool
    display_name: str | None
    created_at: datetime


class AdminUserList(BaseModel):
    items: list[AdminUserRow]
    total: int


class AdminUserStatusUpdate(BaseModel):
    is_active: bool
    reason: str | None = Field(default=None, max_length=300)


class AdminAssessmentRow(BaseModel):
    id: str
    candidate_name: str | None
    candidate_email: str | None
    target_role: str | None
    status: str
    total_questions: int
    started_at: datetime | None
    finished_at: datetime | None
    verified_score: float | None
    published: bool


class AdminAssessmentList(BaseModel):
    items: list[AdminAssessmentRow]


class AdminRankingRow(BaseModel):
    rank: int
    report_id: str
    candidate_name: str | None
    candidate_email: str | None
    target_role: str | None
    ai_test_score: float
    academic_score: float
    integrity_score: float
    verified_score: float
    published: bool
    created_at: datetime


class AdminRankingList(BaseModel):
    items: list[AdminRankingRow]


class AdminSearchRow(BaseModel):
    id: str
    recruiter_email: str | None
    query: str
    filters: dict
    result_count: int
    fallback_mode_used: bool
    model: str
    created_at: datetime


class AdminSearchList(BaseModel):
    items: list[AdminSearchRow]


class AdminActivityRow(BaseModel):
    id: str
    event_type: str
    title: str
    description: str
    user_email: str | None
    actor_email: str | None
    entity_type: str
    entity_id: str
    created_at: datetime


class AdminActivityList(BaseModel):
    items: list[AdminActivityRow]
