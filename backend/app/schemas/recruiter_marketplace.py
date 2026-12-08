from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator


MatchingMode = Literal["vector", "keyword_fallback"]
InviteStatus = Literal["pending", "accepted", "declined", "withdrawn"]


class RecruiterActivityItem(BaseModel):
    id: str
    event_type: str
    title: str
    description: str
    entity_type: str
    entity_id: str
    created_at: datetime


class RecruiterDashboardSummary(BaseModel):
    verified_pool_count: int
    shortlisted_count: int
    pending_requests_count: int
    accepted_requests_count: int
    recent_activity: list[RecruiterActivityItem]


class RecruiterCandidateSearchItem(BaseModel):
    candidate_id: str
    profile_id: str
    full_name: str | None
    target_role: str | None
    university: str | None
    degree: str | None
    location: str | None = None
    skills: list[str]
    tech_stack: list[str]
    verified_score: float | None
    semantic_match_percent: float
    match_explanation: str
    assessment_status: str
    profile_status: str
    is_shortlisted: bool
    has_active_invite: bool
    invite_status: InviteStatus | None = None
    latest_report_id: str | None = None
    booth_note: str | None = None
    is_you: bool = False
    graded_offline: bool = False
    is_sample: bool = False


class RecruiterCandidateSearchResponse(BaseModel):
    items: list[RecruiterCandidateSearchItem]
    total: int
    page: int
    page_size: int
    matching_mode: MatchingMode


class RecruiterProviderSummary(BaseModel):
    """Which provider graded a report. Deliberately never carries raw provider warnings."""

    actual_provider: str
    fallback_used: bool = False
    offline_reason: Literal["budget", "requested", "no_connection"] | None = None


class RecruiterReportPreview(BaseModel):
    report_id: str
    assessment_session_id: str
    overall_score: float
    role_fit: str | None
    summary: str
    strengths: list[str]
    growth_areas: list[str]
    question_feedback_preview: list[dict]
    verified_skills: list[dict] = Field(default_factory=list)
    integrity_evidence: list[dict] = Field(default_factory=list)
    integrity_flags: dict[str, int] = Field(default_factory=dict)
    provider_metadata: RecruiterProviderSummary | None = None


class RecruiterCandidateProfileResponse(BaseModel):
    candidate_id: str
    profile_id: str
    full_name: str | None
    identity_hidden: bool = False
    target_role: str | None
    university: str | None
    degree: str | None
    location: str | None = None
    skills: list[str]
    tech_stack: list[str]
    projects: list[dict]
    work_experience: list[dict]
    verified_score: float | None
    profile_evidence_score: float
    academic_score: float
    consistency_score: float
    integrity_penalty: float
    latest_report: RecruiterReportPreview | None
    is_shortlisted: bool
    has_active_invite: bool
    invite_status: InviteStatus | None = None
    graded_offline: bool = False
    is_sample: bool = False


class RecruiterInviteCreate(BaseModel):
    candidate_id: str
    message: str | None = Field(default=None, max_length=4000)
    proposed_role: str | None = Field(default=None, max_length=160)
    interview_mode: Literal["online", "onsite"] | None = None
    # Bid terms (proposal: "a preliminary salary range or perk")
    salary_min: int | None = Field(default=None, ge=0, le=100_000_000)
    salary_max: int | None = Field(default=None, ge=0, le=100_000_000)
    currency: str = Field(default="PKR", min_length=3, max_length=8)
    perks: list[str] = Field(default_factory=list, max_length=10)
    interview_window: str | None = Field(default=None, max_length=160)

    @model_validator(mode="after")
    def salary_range_is_ordered(self) -> "RecruiterInviteCreate":
        if self.salary_min is not None and self.salary_max is not None and self.salary_min > self.salary_max:
            raise ValueError("salary_min cannot be greater than salary_max")
        self.perks = [perk.strip()[:80] for perk in self.perks if perk and perk.strip()]
        return self


class RecruiterInviteCandidateSummary(BaseModel):
    candidate_id: str
    full_name: str | None
    target_role: str | None
    university: str | None
    verified_score: float | None


class RecruiterInviteItem(BaseModel):
    id: str
    candidate_id: str
    role_title: str
    message: str
    interview_mode: str | None = None
    status: InviteStatus
    created_at: datetime
    updated_at: datetime
    candidate: RecruiterInviteCandidateSummary
    salary_min: int | None = None
    salary_max: int | None = None
    currency: str | None = None
    perks: list[str] = Field(default_factory=list)
    interview_window: str | None = None
    response_message: str | None = None
    responded_at: datetime | None = None
    interview_confirmed_at: datetime | None = None


class RecruiterInviteListResponse(BaseModel):
    items: list[RecruiterInviteItem]


class CandidateRequestCompany(BaseModel):
    company_name: str | None
    recruiter_name: str | None
    industry: str | None = None


class CompanyReputation(BaseModel):
    bids_last_90_days: int
    accepted_bids: int
    response_rate: float | None = None
    median_response_hours: float | None = None
    average_rating: float | None = None
    review_count: int = 0


class CompanyReviewCreate(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=2000)


class CompanyReviewRead(BaseModel):
    id: str
    rating: int
    comment: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class CandidateRequestItem(BaseModel):
    id: str
    recruiter_id: str
    company: CandidateRequestCompany
    role_title: str
    message: str
    interview_mode: str | None = None
    status: InviteStatus
    created_at: datetime
    updated_at: datetime
    salary_min: int | None = None
    salary_max: int | None = None
    currency: str | None = None
    salary_range: str | None = None
    perks: list[str] = Field(default_factory=list)
    interview_window: str | None = None
    response_message: str | None = None
    responded_at: datetime | None = None
    interview_confirmed_at: datetime | None = None
    company_reputation: CompanyReputation | None = None
    can_review: bool = False
    my_review: CompanyReviewRead | None = None


class CandidateRequestListResponse(BaseModel):
    items: list[CandidateRequestItem]
