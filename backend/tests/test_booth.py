import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, get_settings, validate_runtime_settings
from app.models.assessment import AssessmentSession
from app.models.evaluation import EvaluationReport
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


# --- Task 3: booth publishing -------------------------------------------------

BELOW_60_NOTE = "Below 60: shown for the booth tour"


def stub_grading(monkeypatch):
    from tests.test_evaluations import FallbackAIProvider, eval_settings

    monkeypatch.setattr("app.services.evaluation_service.get_settings", lambda: eval_settings())
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: FallbackAIProvider(None))


def make_report(db_session, profile_id, session_id, ai_test_score):
    """A stored report whose publish-time rescore lands near the given AI score."""
    from app.models.evaluation import EvaluationReport

    report = EvaluationReport(
        session_id=session_id,
        candidate_id=profile_id,
        ai_test_score=ai_test_score,
        technical_score=ai_test_score,
        communication_score=ai_test_score,
        problem_solving_score=ai_test_score,
        system_design_score=ai_test_score,
        code_quality_score=ai_test_score,
        project_quality_score=ai_test_score,
        academic_score=80,
        integrity_score=100,
        verified_score=ai_test_score,
        report_json={"question_wise_scores": [], "provider_metadata": {"actual_provider": "stub"}},
        recruiter_summary="Booth report.",
    )
    db_session.add(report)
    db_session.commit()
    return report


def started_guest_report(client, db_session, ai_test_score):
    seed_question_bank(db_session)
    response = client.post("/booth/guest", json=quick())
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    profile = db_session.scalar(
        select(CandidateProfile).where(CandidateProfile.user_id == response.json()["user"]["id"])
    )
    session_id = client.post("/assessments/sessions", json={}, headers=headers).json()["session"]["id"]
    report = make_report(db_session, profile.id, session_id, ai_test_score)
    return headers, profile, report


def test_guest_can_publish_below_60(client, db_session, booth_on):
    headers, profile, report = started_guest_report(client, db_session, 43)
    response = client.post(f"/evaluations/reports/{report.id}/publish", headers=headers)
    assert response.status_code == 200, response.text
    db_session.refresh(report)
    assert report.published is True
    assert report.verified_score < 60
    db_session.refresh(profile)
    assert profile.profile_visibility is True


def test_non_guest_still_needs_60(client, db_session, booth_on):
    headers = standard_candidate(client, db_session)
    profile = db_session.scalar(select(CandidateProfile).where(CandidateProfile.full_name == "Alex Chen"))
    session_id = client.post("/assessments/sessions", json={}, headers=headers).json()["session"]["id"]
    report = make_report(db_session, profile.id, session_id, 39)
    response = client.post(f"/evaluations/reports/{report.id}/publish", headers=headers)
    assert response.status_code == 422
    db_session.refresh(report)
    assert report.published is False


def test_guest_cannot_publish_below_60_when_booth_off(client, db_session, booth_on, monkeypatch):
    headers, _, report = started_guest_report(client, db_session, 43)
    monkeypatch.setattr(get_settings(), "booth_mode", False, raising=False)
    assert client.post(f"/evaluations/reports/{report.id}/publish", headers=headers).status_code == 422


def finish_session(client, headers, session_id, question):
    from tests.test_adaptive_interview import answer

    while question is not None:
        question = answer(client, headers, session_id, question)["next_question"]
    assert client.post(f"/assessments/sessions/{session_id}/finish", json={}, headers=headers).status_code == 200


def test_short_session_auto_publishes_after_report(client, db_session, booth_on, monkeypatch):
    from app.models.evaluation import EvaluationReport
    from app.models.semantic import CandidateEmbedding
    from app.services.assessment_service import generate_report_for_session_job

    stub_grading(monkeypatch)
    headers = start_quick_guest(client, db_session)
    detail = client.post("/assessments/sessions", json={"length": "short"}, headers=headers).json()
    session_id = detail["session"]["id"]
    finish_session(client, headers, session_id, detail["current_question"])

    report = generate_report_for_session_job(db_session, session_id)

    assert report is not None
    stored = db_session.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session_id))
    assert stored.published is True
    profile = db_session.get(CandidateProfile, stored.candidate_id)
    assert profile.profile_visibility is True
    assert db_session.scalar(select(CandidateEmbedding).where(CandidateEmbedding.report_id == stored.id)) is not None
    assert db_session.get(AssessmentSession, session_id).status == "report_ready"


def test_full_path_does_not_auto_publish(client, db_session, booth_on, monkeypatch):
    from app.models.evaluation import EvaluationReport
    from app.services.assessment_service import generate_report_for_session_job

    stub_grading(monkeypatch)
    seed_question_bank(db_session)
    body = quick(path="full", target_role=None, gpa=None, gpa_scale=None)
    token = client.post("/booth/guest", json=body).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    profile = {
        "full_name": "Sana", "university": "FAST", "degree": "BS CS", "graduation_year": 2026,
        "gpa": 3.2, "gpa_scale": 4.0, "target_role": "Frontend Developer",
        "experience_level": "Student / Early Career", "tech_stack": ["React"], "skills": ["React"],
        "profile_complete": True,
    }
    assert client.put("/profiles/candidate/me", json=profile, headers=headers).status_code == 200
    detail = client.post("/assessments/sessions", json={}, headers=headers).json()
    session_id = detail["session"]["id"]
    finish_session(client, headers, session_id, detail["current_question"])

    assert generate_report_for_session_job(db_session, session_id) is not None
    stored = db_session.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session_id))
    assert stored.published is False
    assert db_session.get(AssessmentSession, session_id).status == "report_ready"


def test_auto_publish_failure_keeps_report_ready(client, db_session, booth_on, monkeypatch, caplog):
    from app.models.evaluation import EvaluationReport
    from app.services import evaluation_service
    from app.services.assessment_service import generate_report_for_session_job

    stub_grading(monkeypatch)
    headers = start_quick_guest(client, db_session)
    detail = client.post("/assessments/sessions", json={"length": "short"}, headers=headers).json()
    session_id = detail["session"]["id"]
    finish_session(client, headers, session_id, detail["current_question"])

    def boom(*args, **kwargs):
        raise RuntimeError("publish exploded")

    monkeypatch.setattr(evaluation_service, "publish_report", boom)
    with caplog.at_level("WARNING"):
        report = generate_report_for_session_job(db_session, session_id)

    assert report is not None
    assert "[BOOTH_AUTO_PUBLISH_FAILED]" in caplog.text
    assert db_session.get(AssessmentSession, session_id).status == "report_ready"
    stored = db_session.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session_id))
    assert stored.published is False


def recruiter_search_items(client):
    token = client.post("/booth/guest", json={"role": "recruiter", "visit_id": VISIT}).json()["access_token"]
    response = client.get("/api/v1/recruiter/candidates/search", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200, response.text
    return response.json()["items"]


def test_booth_note_on_card(client, db_session, booth_on):
    headers, _, report = started_guest_report(client, db_session, 43)
    assert client.post(f"/evaluations/reports/{report.id}/publish", headers=headers).status_code == 200
    (item,) = recruiter_search_items(client)
    assert item["verified_score"] < 60
    assert item["booth_note"] == BELOW_60_NOTE

    report.ai_test_score = 70
    report.verified_score = 70
    db_session.commit()
    assert client.post(f"/evaluations/reports/{report.id}/publish", headers=headers).status_code == 200
    (item,) = recruiter_search_items(client)
    assert item["verified_score"] >= 60
    assert item["booth_note"] is None


# --- Task 4: guest-recruiter scope and "This is you" --------------------------

VISIT_B = "visit-9999zzzz"
SEARCH = "/api/v1/recruiter/candidates/search"


def published_guest_candidate(client, db_session, visit, score=55, name="Sana"):
    """A booth candidate for this visit with a published report at the given score."""
    seed_question_bank(db_session)
    response = client.post("/booth/guest", json=quick(visit_id=visit, first_name=name))
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    profile = db_session.scalar(
        select(CandidateProfile).where(CandidateProfile.user_id == response.json()["user"]["id"])
    )
    session_id = client.post("/assessments/sessions", json={}, headers=headers).json()["session"]["id"]
    report = make_report(db_session, profile.id, session_id, score)
    assert client.post(f"/evaluations/reports/{report.id}/publish", headers=headers).status_code == 200
    return profile


def guest_recruiter_headers(client, visit):
    token = client.post("/booth/guest", json={"role": "recruiter", "visit_id": visit}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def two_visits(client, db_session):
    from app.services.search_demo_seed import seed_search_demo_data

    seed_search_demo_data(db_session)
    a = published_guest_candidate(client, db_session, VISIT, name="Alpha")
    b = published_guest_candidate(client, db_session, VISIT_B, name="Bravo")
    return a, b


def real_recruiter_headers(client):
    from tests.test_recruiter_marketplace import auth_header, create_company_profile, signup

    token = signup(client, "real.recruiter@example.com", "recruiter")["access_token"]
    create_company_profile(client, token)
    return auth_header(token)


def test_guest_recruiter_sees_samples_and_own_visit_only(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    response = client.get(SEARCH, headers=guest_recruiter_headers(client, VISIT), params={"page_size": 50})
    ids = {item["candidate_id"] for item in response.json()["items"]}
    assert response.json()["total"] == 31
    assert a.id in ids and b.id not in ids


def test_own_card_pinned_first_with_is_you(client, db_session, booth_on):
    a, _ = two_visits(client, db_session)
    headers = guest_recruiter_headers(client, VISIT)
    for params in ({}, {"q": "accessible user interfaces"}, {"min_score": 80}, {"sort": "score"}):
        items = client.get(SEARCH, headers=headers, params=params).json()["items"]
        assert items[0]["candidate_id"] == a.id, params
        assert items[0]["is_you"] is True
        assert items[0]["verified_score"] <= min([item["verified_score"] for item in items[1:]] or [100])
        assert all(item["is_you"] is False for item in items[1:])


def test_guest_recruiter_cannot_open_other_visit_profile(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    headers = guest_recruiter_headers(client, VISIT)
    assert client.get(f"/api/v1/recruiter/candidates/{b.id}", headers=headers).status_code == 404
    assert client.get(f"/api/v1/recruiter/candidates/{a.id}", headers=headers).status_code == 200
    assert client.get(f"/api/v1/recruiter/candidates/{b.id}/transcript", headers=headers).status_code == 404
    assert client.post(f"/api/v1/recruiter/shortlist/{b.id}", headers=headers).status_code == 404
    assert client.post(f"/api/v1/recruiter/shortlist/{a.id}", headers=headers).status_code == 200
    assert client.post("/api/v1/recruiter/invites", json={"candidate_id": b.id}, headers=headers).status_code == 404


def test_guest_recruiter_other_surfaces_scoped(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    headers = guest_recruiter_headers(client, VISIT)
    assert client.get("/api/v1/recruiter/dashboard/summary", headers=headers).json()["verified_pool_count"] == 31
    recs = client.get("/api/v1/recruiter/recommendations", headers=headers)
    assert recs.status_code == 200, recs.text
    assert b.id not in {row["candidate"]["candidate_id"] for row in recs.json()["items"]}
    found = client.post("/search/candidates", json={"query": "react developer", "limit": 50}, headers=headers)
    assert found.status_code == 200, found.text
    ids = {row["candidate_id"] for row in found.json()["results"]}
    assert ids and b.id not in ids


def test_real_recruiter_sees_everyone(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    headers = real_recruiter_headers(client)
    items = client.get(SEARCH, headers=headers, params={"page_size": 50}).json()["items"]
    assert {a.id, b.id} <= {item["candidate_id"] for item in items}
    assert len(items) == 32
    assert all(item["is_you"] is False for item in items)
    assert client.get(f"/api/v1/recruiter/candidates/{b.id}", headers=headers).status_code == 200


def test_legacy_routes_scoped_for_guest_recruiter(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    sample = db_session.scalar(select(CandidateProfile).where(CandidateProfile.full_name == "Maya Iqbal"))
    headers = guest_recruiter_headers(client, VISIT)
    invite = {"candidate_id": b.id, "role_title": "Frontend Engineer", "message": "Hello there, interview?"}
    assert client.post(f"/saved-candidates/{b.id}", headers=headers).status_code == 404
    assert client.post("/invites", json=invite, headers=headers).status_code == 404
    assert client.post(f"/embeddings/candidates/{b.id}/rebuild", headers=headers).status_code == 404
    for own in (a, sample):
        assert client.post(f"/saved-candidates/{own.id}", headers=headers).status_code in (200, 201)
        assert client.post(f"/embeddings/candidates/{own.id}/rebuild", headers=headers).status_code == 200
    assert client.post("/invites", json={**invite, "candidate_id": a.id}, headers=headers).status_code in (200, 201)
    real = real_recruiter_headers(client)
    assert client.post(f"/saved-candidates/{b.id}", headers=real).status_code in (200, 201)
    assert client.post(f"/embeddings/candidates/{b.id}/rebuild", headers=real).status_code == 200
    assert client.post("/invites", json={**invite, "candidate_id": b.id}, headers=real).status_code in (200, 201)


def test_guest_leaderboard_scoped(client, db_session, booth_on):
    a, b = two_visits(client, db_session)
    response = client.get(
        "/api/v1/recruiter/leaderboard", headers=guest_recruiter_headers(client, VISIT), params={"page_size": 50}
    )
    assert response.status_code == 200, response.text
    ids = {item["candidate_id"] for item in response.json()["items"]}
    assert a.id in ids and b.id not in ids
    assert response.json()["total"] == 31


def test_visible_to_viewer_rules():
    from app.services.booth_service import visible_to_viewer

    def user(guest, visit=None):
        return User(email="x@y.z", password_hash="x", role="candidate", is_booth_guest=guest, booth_visit_id=visit)

    class R:
        def __init__(self, sample):
            self.report_json = {"sample": True} if sample else {}

    assert visible_to_viewer(None, user(True, "a"))
    assert visible_to_viewer(user(False), user(True, "a"))
    assert visible_to_viewer(user(False), user(False), R(False))
    assert visible_to_viewer(user(True, "a"), user(False), R(True))
    assert not visible_to_viewer(user(True, "a"), user(False), R(False))
    assert not visible_to_viewer(user(True, "a"), user(False))
    assert visible_to_viewer(user(True, "a"), user(True, "a"))
    assert not visible_to_viewer(user(True, "a"), user(True, "b"), R(True))
    assert not visible_to_viewer(user(True, "a"), user(True, None))


def test_real_signup_invisible_to_guest_recruiter(client, db_session, booth_on):
    """A real (non-guest, non-sample) published candidate never shows to a guest recruiter."""
    a, real = two_visits(client, db_session)
    real_user = db_session.get(User, real.user_id)
    real_user.is_booth_guest = False
    real_user.booth_visit_id = None
    db_session.commit()
    headers = guest_recruiter_headers(client, VISIT)
    items = client.get(SEARCH, headers=headers, params={"page_size": 50}).json()
    assert items["total"] == 31 and real.id not in {item["candidate_id"] for item in items["items"]}
    assert client.get(f"/api/v1/recruiter/candidates/{real.id}", headers=headers).status_code == 404
    invite = {"candidate_id": real.id, "role_title": "Frontend Engineer", "message": "Hello there, interview?"}
    assert client.post("/invites", json=invite, headers=headers).status_code == 404
    assert client.post("/api/v1/recruiter/invites", json={"candidate_id": real.id}, headers=headers).status_code == 404
    assert client.post(f"/saved-candidates/{real.id}", headers=headers).status_code == 404
    board = client.get("/api/v1/recruiter/leaderboard", headers=headers, params={"page_size": 50}).json()
    assert real.id not in {item["candidate_id"] for item in board["items"]}
    assert client.get("/api/v1/recruiter/dashboard/summary", headers=headers).json()["verified_pool_count"] == 31

    real_recruiter = real_recruiter_headers(client)
    seen = client.get(SEARCH, headers=real_recruiter, params={"page_size": 50}).json()
    assert real.id in {item["candidate_id"] for item in seen["items"]}
    assert client.get(f"/api/v1/recruiter/candidates/{real.id}", headers=real_recruiter).status_code == 200


# ---------------------------------------------------------------------------------------
# Thirty labelled sample candidates (Task 11)
# ---------------------------------------------------------------------------------------


def test_seed_creates_thirty_samples_idempotently(db_session):
    from app.models.semantic import CandidateEmbedding
    from app.services.assessment_service import normalize_profile_role
    from app.services.search_demo_seed import DEMO_SEARCH_CANDIDATES, seed_search_demo_data

    seed_search_demo_data(db_session)
    seed_search_demo_data(db_session)
    profiles = db_session.scalars(select(CandidateProfile).where(CandidateProfile.profile_visibility.is_(True))).all()
    assert len(profiles) == 30
    assert len(db_session.scalars(select(CandidateEmbedding)).all()) == 30
    assert 8 <= sum(1 for profile in profiles if profile.anonymous_until_bid) <= 12
    assert {normalize_profile_role(profile) for profile in profiles} == {
        "frontend", "backend", "full_stack", "ai_ml", "database", "general"
    }
    assert {profile.university for profile in profiles} == {
        "FAST NUCES", "LUMS", "NUST", "COMSATS", "UET", "ITU", "IBA"
    }
    reports = db_session.scalars(select(EvaluationReport)).all()
    assert len(reports) == 30
    assert all(report.report_json["sample"] is True and report.published for report in reports)
    assert min(report.verified_score for report in reports) == 62
    assert max(report.verified_score for report in reports) == 94
    risks = [report.report_json["integrity_summary"]["risk_level"] for report in reports]
    assert risks.count("moderate") == 2 and set(risks) == {"clean", "moderate"}
    for key in ("slug", "email", "full_name"):
        assert len({item[key] for item in DEMO_SEARCH_CANDIDATES}) == 30
    texts = [report.recruiter_summary for report in reports]
    assert len(set(texts)) == 30


def test_seed_retags_old_unlabelled_reports(db_session):
    from app.services.search_demo_seed import seed_search_demo_data

    seed_search_demo_data(db_session)
    report = db_session.scalars(select(EvaluationReport)).first()
    report.report_json = {k: v for k, v in report.report_json.items() if k != "sample"}
    db_session.commit()
    seed_search_demo_data(db_session)
    db_session.refresh(report)
    assert report.report_json["sample"] is True


def test_is_sample_flag(client, db_session, booth_on):
    a, _ = two_visits(client, db_session)
    for headers in (guest_recruiter_headers(client, VISIT), real_recruiter_headers(client)):
        items = client.get(SEARCH, headers=headers, params={"page_size": 50}).json()["items"]
        flags = {item["candidate_id"]: item["is_sample"] for item in items}
        assert flags[a.id] is False
        assert sum(flags.values()) == 30
    headers = guest_recruiter_headers(client, VISIT)
    sample = db_session.scalar(select(CandidateProfile).where(CandidateProfile.full_name == "Maya Iqbal"))
    assert client.get(f"/api/v1/recruiter/candidates/{sample.id}", headers=headers).json()["is_sample"] is True
    assert client.get(f"/api/v1/recruiter/candidates/{a.id}", headers=headers).json()["is_sample"] is False
    board = client.get("/api/v1/recruiter/leaderboard", headers=headers, params={"page_size": 50}).json()
    by_id = {item["candidate_id"]: item["is_sample"] for item in board["items"]}
    assert by_id[sample.id] is True and by_id[a.id] is False


def test_sample_label_does_not_depend_on_booth_mode(client, db_session):
    from app.services.search_demo_seed import seed_search_demo_data

    seed_search_demo_data(db_session)
    items = client.get(SEARCH, headers=real_recruiter_headers(client), params={"page_size": 50}).json()["items"]
    assert len(items) == 30 and all(item["is_sample"] is True for item in items)


# ---------------------------------------------------------------------------------------
# Big-screen board (Task 12)
# ---------------------------------------------------------------------------------------

BOARD = "/booth/board"


def _bid(db_session, profile, recruiter):
    from app.models.marketplace import Invite

    db_session.add(
        Invite(
            candidate_id=profile.id,
            recruiter_id=recruiter.id,
            role_title="Frontend Developer",
            normalized_role_title="frontend developer",
            message="Hi",
            opportunity_type="full_time",
        )
    )
    db_session.commit()


def test_board_lists_todays_published_guests_only(client, db_session, booth_on):
    from datetime import datetime, timedelta, timezone

    from app.services.search_demo_seed import seed_search_demo_data

    seed_search_demo_data(db_session)  # samples: published, but never on the board
    today = published_guest_candidate(client, db_session, VISIT, score=55, name="Alpha")
    old = published_guest_candidate(client, db_session, VISIT_B, score=70, name="Bravo")
    db_session.get(User, old.user_id).created_at = datetime.now(timezone.utc) - timedelta(days=1, hours=1)
    db_session.commit()
    # An unpublished guest counts as a visitor, not as a finisher.
    response = client.post("/booth/guest", json=quick(visit_id="visit-unpub0001", first_name="Cleo"))
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    profile = db_session.scalar(select(CandidateProfile).where(CandidateProfile.user_id == response.json()["user"]["id"]))
    session_id = client.post("/assessments/sessions", json={}, headers=headers).json()["session"]["id"]
    make_report(db_session, profile.id, session_id, 80)
    # A booth guest whose report carries the sample tag is excluded as well.
    tagged = published_guest_candidate(client, db_session, "visit-sample0001", score=90, name="Dana")
    tagged_report = db_session.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == tagged.id))
    tagged_report.report_json = {**tagged_report.report_json, "sample": True}
    db_session.commit()

    body = client.get(BOARD).json()
    assert [entry["rank"] for entry in body["entries"]] == [1]
    today_report = db_session.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == today.id))
    assert body["entries"][0]["verified_score"] == round(today_report.verified_score, 2)
    assert body["entries"][0]["display_name"].startswith("Candidate #")
    assert body["visitors_today"] == 3  # Alpha, Cleo, Dana; Bravo was created yesterday
    assert body["finished_today"] == 1
    assert body["last_finished_at"] is not None
    assert set(body["entries"][0]) == {
        "rank", "display_name", "role_label", "verified_score", "integrity_risk", "graded_offline"
    }
    assert body["entries"][0]["graded_offline"] is True
    assert body["entries"][0]["role_label"] == "Frontend"
    assert body["entries"][0]["integrity_risk"] == "clean"
    assert today.id not in str(body)


def test_board_ranks_by_score_and_has_a_cap_of_twenty(client, db_session, booth_on):
    from app.services import booth_service

    for index, score in enumerate([60, 90, 75]):
        published_guest_candidate(client, db_session, f"visit-rank000{index}", score=score, name=f"N{index}")
    scores = [entry["verified_score"] for entry in client.get(BOARD).json()["entries"]]
    assert scores == sorted(scores, reverse=True) and len(scores) == 3
    assert booth_service.BOARD_LIMIT == 20


def test_board_shows_name_after_bid(client, db_session, booth_on):
    profile = published_guest_candidate(client, db_session, VISIT, score=55, name="Sana")
    assert client.get(BOARD).json()["entries"][0]["display_name"].startswith("Candidate #")
    client.post("/booth/guest", json={"role": "recruiter", "visit_id": VISIT_B})
    _bid(db_session, profile, db_session.scalar(select(User).where(User.role == "recruiter")))
    body = client.get(BOARD).json()
    assert body["entries"][0]["display_name"] == "Sana"
    assert "@" not in str(body) and VISIT not in str(body)


def test_board_shows_first_name_only_after_bid(client, db_session, booth_on):
    profile = published_guest_candidate(client, db_session, VISIT, score=55, name="Sana Khan")
    client.post("/booth/guest", json={"role": "recruiter", "visit_id": VISIT_B})
    _bid(db_session, profile, db_session.scalar(select(User).where(User.role == "recruiter")))
    body = client.get(BOARD).json()
    assert body["entries"][0]["display_name"] == "Sana"
    assert "Khan" not in str(body)


def test_board_keeps_alias_when_visitor_gave_no_name(client, db_session, booth_on):
    profile = published_guest_candidate(client, db_session, VISIT, score=55, name=" ")
    client.post("/booth/guest", json={"role": "recruiter", "visit_id": VISIT_B})
    _bid(db_session, profile, db_session.scalar(select(User).where(User.role == "recruiter")))
    assert client.get(BOARD).json()["entries"][0]["display_name"].startswith("Candidate #")


def test_board_404_when_off(client):
    assert client.get(BOARD).status_code == 404
