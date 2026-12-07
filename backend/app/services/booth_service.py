import logging
import secrets

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models.assessment import AssessmentSession
from app.models.evaluation import EvaluationReport
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.user import User
from app.schemas.booth import BoothGuestRequest

logger = logging.getLogger(__name__)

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


def booth_guest_skips_publish_minimum(user: User | None) -> bool:
    """Booth guests may publish below the usual score minimum, for the tour."""
    return bool(get_settings().booth_mode and user is not None and user.is_booth_guest)


def auto_publish_booth_report(db: Session, session: AssessmentSession, report: EvaluationReport) -> None:
    """Publish a quick-path booth guest's report once it is ready. Never raises."""
    try:
        if report.published:
            return
        if (session.session_plan_metadata or {}).get("length") != "short":
            return
        candidate = report.candidate
        if not booth_guest_skips_publish_minimum(candidate.user if candidate is not None else None):
            return
        from app.services.evaluation_service import publish_report

        publish_report(db, report)
    except Exception as exc:
        db.rollback()
        logger.warning(
            "[BOOTH_AUTO_PUBLISH_FAILED] session_id=%s report_id=%s error=%s",
            getattr(session, "id", None),
            getattr(report, "id", None),
            exc,
        )


def is_own_booth_candidate(viewer: User | None, candidate_user: User | None) -> bool:
    """True when the viewer is a booth guest looking at their own visit's guest candidate."""
    return bool(
        viewer is not None
        and candidate_user is not None
        and viewer.is_booth_guest
        and candidate_user.is_booth_guest
        and viewer.booth_visit_id
        and viewer.booth_visit_id == candidate_user.booth_visit_id
    )


def visible_to_viewer(viewer: User | None, candidate_user: User | None) -> bool:
    """A booth guest sees sample (non-guest) candidates and their own visit only; everyone else sees all."""
    if viewer is None or not viewer.is_booth_guest:
        return True
    if candidate_user is None or not candidate_user.is_booth_guest:
        return True
    return is_own_booth_candidate(viewer, candidate_user)
