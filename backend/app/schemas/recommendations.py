from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.recruiter_marketplace import RecruiterCandidateSearchItem


class SavedSearchCreate(BaseModel):
    name: str = Field(default="", max_length=120)
    query: str = Field(min_length=2, max_length=1000)
    filters: dict = Field(default_factory=dict)
    alerts_enabled: bool = True


class SavedSearchRead(BaseModel):
    id: str
    name: str
    query: str
    filters: dict = Field(validation_alias="filters_json")
    alerts_enabled: bool
    created_at: datetime

    model_config = {"from_attributes": True, "populate_by_name": True}


class RecommendationItem(BaseModel):
    reason: str
    candidate: RecruiterCandidateSearchItem


class RecommendationResponse(BaseModel):
    personalized: bool
    signals: list[str]
    items: list[RecommendationItem]
