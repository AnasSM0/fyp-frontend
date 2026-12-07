import secrets

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.user import User
from app.schemas.booth import BoothGuestRequest

BOOTH_EMAIL_DOMAIN = "booth.hirdup.example"
DEFAULT_VISITOR_NAME = "Booth Visitor"

ROLE_TEMPLATES: dict[str, dict] = {
    "frontend": {
        "target_role": "Frontend Developer",
        "skills": ["React", "TypeScript", "CSS", "Accessibility", "Web Performance"],
        "tech_stack": ["React", "Next.js", "TypeScript", "Tailwind CSS"],
        "project": "Built a responsive dashboard in React and TypeScript with reusable components.",
    },
    "backend": {
        "target_role": "Backend Developer",
        "skills": ["Python", "REST APIs", "Authentication", "Testing", "System Design"],
        "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker"],
        "project": "Built a REST API with authentication, background jobs and automated tests.",
    },
    "full_stack": {
        "target_role": "Full Stack Developer",
        "skills": ["React", "TypeScript", "Python", "REST APIs", "System Design"],
        "tech_stack": ["React", "Next.js", "TypeScript", "FastAPI"],
        "project": "Built a full stack web app with a React frontend and a FastAPI backend.",
    },
    "ai_ml": {
        "target_role": "AI/ML Engineer",
        "skills": ["Python", "Machine Learning", "Data Analysis", "LLM Prompting", "Model Evaluation"],
        "tech_stack": ["Python", "PyTorch", "scikit-learn", "Pandas"],
        "project": "Trained and evaluated a text classifier and served it behind an API.",
    },
    "database": {
        "target_role": "Database Engineer",
        "skills": ["SQL", "Data Modeling", "Query Optimization", "Indexing", "Migrations"],
        "tech_stack": ["PostgreSQL", "SQL", "Redis", "Alembic"],
        "project": "Designed a normalized schema and tuned slow queries with indexes.",
    },
}


def guest_email(role: str, visit_id: str) -> str:
    return f"booth-{role}-{visit_id.lower()}@{BOOTH_EMAIL_DOMAIN}"


def _find_guest(db: Session, email: str) -> User | None:
    # Only real booth guests: a normally registered account must never be adopted.
    return db.scalar(select(User).where(User.email == email, User.is_booth_guest.is_(True)))


def _display_name(request: BoothGuestRequest) -> str:
    return (request.first_name or "").strip() or DEFAULT_VISITOR_NAME


def _add_profile(db: Session, user: User, request: BoothGuestRequest) -> None:
    name = _display_name(request)
    if request.role == "recruiter":
        db.add(
            CompanyProfile(
                user_id=user.id,
                company_name="Booth Visitor Co",
                recruiter_name=name,
                industry="Software",
                role_title="Technical Recruiter",
            )
        )
        return
    if request.path == "full":
        # No profile row: the visitor builds it through onboarding, where
        # PUT /profiles/candidate/me defaults booth guests to anonymous.
        return
    template = ROLE_TEMPLATES[request.target_role]
    db.add(
        CandidateProfile(
            user_id=user.id,
            full_name=name,
            university="Booth visitor",
            degree="BS Computer Science",
            target_role=template["target_role"],
            experience_level="Student / Early Career",
            gpa=request.gpa,
            gpa_scale=request.gpa_scale,
            skills=list(template["skills"]),
            tech_stack=list(template["tech_stack"]),
            anonymous_until_bid=True,
            profile_complete=True,
        )
    )


def create_or_get_booth_guest(db: Session, request: BoothGuestRequest) -> User:
    email = guest_email(request.role, request.visit_id)
    user = _find_guest(db, email)
    if user is not None:
        return user
    user = User(
        email=email,
        # Random unknowable secret: guests only ever sign in via /booth/guest.
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role=request.role,
        is_active=True,
        is_booth_guest=True,
        booth_visit_id=request.visit_id,
    )
    db.add(user)
    try:
        db.flush()
        _add_profile(db, user, request)
        db.commit()
    except IntegrityError:
        # Two taps of the same visit raced; the other request created it.
        db.rollback()
        existing = _find_guest(db, email)
        if existing is None:
            raise
        return existing
    db.refresh(user)
    return user
