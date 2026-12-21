from typing import Literal

from pydantic import BaseModel, EmailStr

UserRole = Literal["candidate", "recruiter", "admin"]
# Self-service signup never creates admins; they are seeded by an operator.
SignupRole = Literal["candidate", "recruiter"]


class UserRead(BaseModel):
    id: str
    email: EmailStr
    role: UserRole
    is_active: bool

    model_config = {"from_attributes": True}
