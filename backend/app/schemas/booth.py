from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.profile import ALLOWED_GPA_SCALES

BoothTargetRole = Literal["frontend", "backend", "full_stack", "ai_ml", "database"]


class BoothGuestRequest(BaseModel):
    role: Literal["candidate", "recruiter"]
    visit_id: str = Field(pattern=r"^[A-Za-z0-9-]{8,64}$")
    path: Literal["quick", "full"] = "quick"
    target_role: BoothTargetRole | None = None
    gpa: float | None = None
    gpa_scale: float | None = None
    first_name: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def check_quick_candidate(self) -> "BoothGuestRequest":
        if self.role == "candidate" and self.path == "quick":
            if self.target_role is None:
                raise ValueError("target_role is required for the quick path")
            if self.gpa is None or self.gpa_scale is None:
                raise ValueError("gpa and gpa_scale are required for the quick path")
            if self.gpa_scale not in ALLOWED_GPA_SCALES:
                raise ValueError("gpa_scale must be 4, 5 or 10")
            if self.gpa < 0 or self.gpa > self.gpa_scale:
                raise ValueError("gpa must be between 0 and gpa_scale")
        return self


class BoothBoardEntry(BaseModel):
    """One row of the public big-screen board. Deliberately free of ids and contact details."""

    rank: int
    display_name: str
    role_label: str
    verified_score: float
    integrity_risk: str
    graded_offline: bool


class BoothBoardResponse(BaseModel):
    visitors_today: int
    finished_today: int
    last_finished_at: datetime | None = None
    entries: list[BoothBoardEntry]


class BoothUsageResponse(BaseModel):
    date: str
    calls: int
    failed_calls: int
    prompt_tokens: int
    completion_tokens: int
    estimated_cost_usd: float
    cap: int
    cap_reached: bool
