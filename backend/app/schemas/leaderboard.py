from pydantic import BaseModel, Field

from app.schemas.marketplace import InviteStatus


class LeaderboardEntry(BaseModel):
    rank: int
    candidate_id: str
    full_name: str | None
    target_role: str | None
    domain: str
    domain_label: str
    verified_score: float
    ai_test_score: float
    integrity_score: float
    top_skills: list[str] = Field(default_factory=list)
    summary: str | None = None
    is_shortlisted: bool = False
    invite_status: InviteStatus | None = None
    graded_offline: bool = False
    is_sample: bool = False


class LeaderboardResponse(BaseModel):
    domain: str
    domain_label: str
    domains: dict[str, str]
    total: int
    page: int
    page_size: int
    items: list[LeaderboardEntry]


class CandidateRankResponse(BaseModel):
    published: bool
    global_rank: int | None = None
    global_total: int | None = None
    domain: str | None = None
    domain_label: str | None = None
    domain_rank: int | None = None
    domain_total: int | None = None
    percentile: float | None = None
    verified_score: float | None = None
