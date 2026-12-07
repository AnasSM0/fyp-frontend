import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, get_settings, validate_runtime_settings
from app.models.assessment import AssessmentSession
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


def start_quick_guest(client, db_session, visit=VISIT):
    seed_question_bank(db_session)
    token = client.post("/booth/guest", json=quick(visit_id=visit)).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_short_session_has_three_planned_questions(client, db_session, booth_on):
    from app.services.assessment_service import question_bucket

    headers = start_quick_guest(client, db_session)
    response = client.post("/assessments/sessions", json={"length": "short"}, headers=headers)
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["session"]["total_questions"] == 3
    questions = client.get(f"/assessments/sessions/{detail['session']['id']}", headers=headers).json()["questions"]
    buckets = [
        question_bucket(item["question_type"], item["category"], item.get("title"))
        for item in sorted(questions, key=lambda item: item["order_index"])
    ]
    assert buckets == ["role_conceptual", "debugging", "coding"]
    session = db_session.get(AssessmentSession, detail["session"]["id"])
    assert session.session_plan_metadata["length"] == "short"
    assert session.session_plan_metadata["bucket_plan"] == ["role_conceptual", "debugging", "coding"]


def test_short_session_allows_one_follow_up(client, db_session, booth_on, monkeypatch):
    from tests.test_adaptive_interview import SHORT_ANSWER, answer

    monkeypatch.setattr(get_settings(), "follow_up_mode", "heuristic")
    headers = start_quick_guest(client, db_session)
    detail = client.post("/assessments/sessions", json={"length": "short"}, headers=headers).json()
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    while question is not None:
        assert len(SHORT_ANSWER.split()) < 10
        question = answer(client, headers, session_id, question)["next_question"]
    session = client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    follow_ups = [item for item in session["questions"] if item["kind"] == "follow_up"]
    assert len(follow_ups) <= 1
    assert len(session["questions"]) <= 4


def test_short_session_follow_up_cap_is_one_with_eager_decider(client, db_session, booth_on, monkeypatch):
    from tests.test_adaptive_interview import AlwaysAsk, answer, use_decider

    use_decider(monkeypatch, AlwaysAsk())
    headers = start_quick_guest(client, db_session)
    detail = client.post("/assessments/sessions", json={"length": "short"}, headers=headers).json()
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    while question is not None:
        question = answer(client, headers, session_id, question)["next_question"]
    session = client.get(f"/assessments/sessions/{session_id}", headers=headers).json()
    assert len([item for item in session["questions"] if item["kind"] == "follow_up"]) == 1
    assert len(session["questions"]) == 4


def standard_candidate(client, db_session):
    from tests.test_assessments import auth_header, create_candidate_profile, signup

    seed_question_bank(db_session)
    token = signup(client, "short-refused@example.com", "candidate")["access_token"]
    create_candidate_profile(client, token)
    return auth_header(token)


REFUSAL = "Short assessments are only available in booth mode."


def test_short_refused_for_non_guest(client, db_session, booth_on):
    headers = standard_candidate(client, db_session)
    response = client.post("/assessments/sessions", json={"length": "short"}, headers=headers)
    assert response.status_code == 422
    assert response.json()["detail"] == REFUSAL


def test_short_refused_when_booth_off(client, db_session):
    headers = standard_candidate(client, db_session)
    response = client.post("/assessments/sessions", json={"length": "short"}, headers=headers)
    assert response.status_code == 422
    assert response.json()["detail"] == REFUSAL


def test_standard_plan_unchanged(client, db_session):
    headers = standard_candidate(client, db_session)
    detail = client.post("/assessments/sessions", json={}, headers=headers).json()
    assert detail["session"]["total_questions"] == 6
    session = db_session.get(AssessmentSession, detail["session"]["id"])
    assert session.session_plan_metadata["bucket_plan"] == [
        "role_conceptual", "role_conceptual", "system_design", "debugging", "coding", "communication",
    ]
    assert session.session_plan_metadata["length"] == "standard"
