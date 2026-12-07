import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, get_settings, validate_runtime_settings
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.user import User
from app.services.question_bank_seed import seed_question_bank

VISIT = "visit-1234abcd"


@pytest.fixture()
def booth_on(monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_mode", True, raising=False)


def quick(**overrides):
    body = {
        "role": "candidate",
        "visit_id": VISIT,
        "path": "quick",
        "target_role": "frontend",
        "gpa": 3.2,
        "gpa_scale": 4.0,
        "first_name": "Sana",
    }
    body.update(overrides)
    return body


def test_booth_routes_404_when_off(client):
    assert client.post("/booth/guest", json=quick()).status_code == 404


def test_quick_guest_candidate_is_ready_to_start(client, db_session, booth_on):
    seed_question_bank(db_session)
    response = client.post("/booth/guest", json=quick())
    assert response.status_code == 200
    token = response.json()["access_token"]
    user = db_session.scalar(select(User).where(User.id == response.json()["user"]["id"]))
    assert user.is_booth_guest is True
    assert user.booth_visit_id == VISIT
    assert user.email.endswith("@booth.hirdup.example")
    profile = db_session.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id))
    assert profile.full_name == "Sana"
    assert profile.anonymous_until_bid is True
    assert profile.profile_complete is True
    assert profile.university == "Booth visitor"
    assert len(profile.skills) == 5
    started = client.post(
        "/assessments/sessions", json={}, headers={"Authorization": f"Bearer {token}"}
    )
    assert started.status_code in (200, 201), started.text


def test_quick_guest_without_name_is_booth_visitor(client, db_session, booth_on):
    body = quick()
    del body["first_name"]
    user_id = client.post("/booth/guest", json=body).json()["user"]["id"]
    profile = db_session.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user_id))
    assert profile.full_name == "Booth Visitor"


def test_quick_guest_requires_role_and_valid_gpa(client, booth_on):
    assert client.post("/booth/guest", json=quick(target_role=None)).status_code == 422
    assert client.post("/booth/guest", json=quick(gpa=5.0)).status_code == 422


def test_full_guest_has_no_profile_and_defaults_to_anonymous(client, db_session, booth_on):
    body = quick(path="full", target_role=None, gpa=None, gpa_scale=None)
    response = client.post("/booth/guest", json=body)
    assert response.status_code == 200
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    user_id = response.json()["user"]["id"]
    assert db_session.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user_id)) is None
    assert client.post("/assessments/sessions", json={}, headers=headers).status_code in (404, 409)
    saved = client.put("/profiles/candidate/me", json={"full_name": "Sana"}, headers=headers)
    assert saved.status_code == 200, saved.text
    assert saved.json()["anonymous_until_bid"] is True
    assert saved.json()["profile_complete"] is False


def test_recruiter_guest_gets_company_profile(client, db_session, booth_on):
    body = {"role": "recruiter", "visit_id": VISIT, "first_name": "Omar"}
    response = client.post("/booth/guest", json=body)
    assert response.status_code == 200
    profile = db_session.scalar(
        select(CompanyProfile).where(CompanyProfile.user_id == response.json()["user"]["id"])
    )
    assert profile.company_name == "Booth Visitor Co"
    assert profile.recruiter_name == "Omar"


def test_guest_is_idempotent_per_visit_and_role(client, db_session, booth_on):
    first = client.post("/booth/guest", json=quick()).json()["user"]["id"]
    again = client.post("/booth/guest", json=quick()).json()["user"]["id"]
    assert first == again
    recruiter = client.post("/booth/guest", json={"role": "recruiter", "visit_id": VISIT}).json()
    assert recruiter["user"]["id"] != first
    other = db_session.scalar(select(User).where(User.id == recruiter["user"]["id"]))
    assert other.booth_visit_id == VISIT


def test_guest_password_cannot_log_in(client, booth_on):
    email = client.post("/booth/guest", json=quick()).json()["user"]["email"]
    for password in ("password", "demo1234", "booth-guest"):
        assert client.post("/auth/login", json={"email": email, "password": password}).status_code == 401


def test_production_refuses_booth_mode():
    settings = Settings(app_env="production", booth_mode=True, jwt_secret_key="x" * 40)
    with pytest.raises(RuntimeError, match="BOOTH_MODE"):
        validate_runtime_settings(settings)


def test_registered_account_cannot_be_taken_over_via_booth_guest(client, db_session, booth_on):
    from app.core.security import hash_password
    from app.services.booth_service import guest_email

    victim = User(
        email=guest_email("candidate", VISIT),
        password_hash=hash_password("password123"),
        role="candidate",
        is_active=True,
    )
    db_session.add(victim)
    db_session.commit()
    with pytest.raises(IntegrityError):
        client.post("/booth/guest", json=quick())
    db_session.refresh(victim)
    assert victim.is_booth_guest is False


def test_race_path_reraises_when_no_guest_exists(db_session, monkeypatch):
    from app.schemas.booth import BoothGuestRequest
    from app.services import booth_service

    def boom(*args, **kwargs):
        raise IntegrityError("insert", {}, Exception("profile insert failed"))

    monkeypatch.setattr(booth_service, "_add_profile", boom)
    with pytest.raises(IntegrityError):
        booth_service.create_or_get_booth_guest(db_session, BoothGuestRequest(**quick()))
