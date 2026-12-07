from typing import Literal

from pydantic import BaseModel

UserRole = Literal["candidate", "recruiter"]


class UserRead(BaseModel):
    id: str
    # Output-only: str (not EmailStr) so the reserved booth guest domain serializes.
    email: str
    role: UserRole
    is_active: bool

    model_config = {"from_attributes": True}
