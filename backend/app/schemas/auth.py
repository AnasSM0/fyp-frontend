from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.user import SignupRole, UserRead


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: SignupRole

    @field_validator("email")
    @classmethod
    def reject_booth_domain(cls, value: str) -> str:
        if value.lower().endswith("@booth.hirdup.example"):
            raise ValueError("This email domain is reserved")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class DemoLoginRequest(BaseModel):
    role: Literal["candidate", "recruiter", "admin"]


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead
