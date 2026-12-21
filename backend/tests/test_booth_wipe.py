"""After-event wipe: every booth guest and everything they own goes, nothing else."""

import pytest
from sqlalchemy import inspect, select, text

from app.core.config import get_settings
from app.db.base import Base
from app.models.ai_usage import AIUsageEvent
from app.models.assessment import AssessmentAnswer, AssessmentQuestion, AssessmentSession
from app.models.evaluation import EvaluationReport
from app.models.integrity import IntegrityEvent
from app.models.marketplace import ActivityEvent, CompanyReview, Invite, Notification, SavedCandidate
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.rag import AssessmentRetrieval
from app.models.semantic import CandidateEmbedding, RecruiterSearch, SavedSearch
from app.models.user import User
from app.schemas.marketplace import InviteRespond
from app.schemas.recruiter_marketplace import CompanyReviewCreate
from app.services import bid_service, marketplace_service
from app.services.demo_accounts import DEMO_RECRUITER_EMAIL, seed_demo_accounts
from app.services.notification_service import notify
from app.services.question_bank_seed import seed_question_bank
from app.services.search_demo_seed import seed_search_demo_data
from tests.test_booth import (
    VISIT,
    VISIT_B,
    guest_recruiter_headers,
    make_report,
    published_guest_candidate,
)

RECRUITER_INVITES = "/api/v1/recruiter/invites"
SHORTLIST = "/api/v1/recruiter/shortlist"


@pytest.fixture()
def booth_on(monkeypatch):
    monkeypatch.setattr(get_settings(), "booth_mode", True, raising=False)


def snapshot(db) -> dict[str, dict]:
    """Every row of every table, all columns (repr: JSON/vector values are unhashable)."""
    db.rollback()
    result = {}
    for table in Base.metadata.sorted_tables:
        pk = [column.name for column in table.primary_key.columns]
        rows = db.execute(select(*table.columns)).mappings().all()
        result[table.name] = {
            tuple(row[name] for name in pk): tuple(repr(row[column.name]) for column in table.columns) for row in rows
        }
    return result

def guest_user(db, visit, role):
    return db.scalar(
        select(User).where(User.is_booth_guest.is_(True), User.booth_visit_id == visit, User.role == role)
    )


def build_event(client, db):
    """Samples + demo accounts first, then two full visits (candidate and recruiter each)."""
    seed_question_bank(db)
    seed_search_demo_data(db)
    seed_demo_accounts(db)
    demo_recruiter = db.scalar(select(User).where(User.email == DEMO_RECRUITER_EMAIL))
    sample_profile = db.scalar(
        select(CandidateProfile).join(User, CandidateProfile.user_id == User.id).where(User.is_booth_guest.is_(False))
    )
    # Pre-existing demo-account state that must survive untouched.
    notify(db, user_id=demo_recruiter.id, type="demo_welcome", title="Welcome", body="demo")
    db.add(SavedSearch(recruiter_id=demo_recruiter.id, name="demo search", query="react"))
    db.add(SavedCandidate(recruiter_id=demo_recruiter.id, candidate_id=sample_profile.id))
    db.add(AIUsageEvent(purpose="grading", provider="stub", model="m", session_id=None, success=True))
    db.commit()
    before = snapshot(db)

    alpha = published_guest_candidate(client, db, VISIT, score=55, name="Alpha")
    bravo = published_guest_candidate(client, db, VISIT_B, score=60, name="Bravo")
    headers_a = guest_recruiter_headers(client, VISIT)
    headers_b = guest_recruiter_headers(client, VISIT_B)
    recruiter_a = guest_user(db, VISIT, "recruiter")
    recruiter_b = guest_user(db, VISIT_B, "recruiter")

    # Guest recruiters bid on their own visit's candidate AND on a sample candidate.
    own = client.post(RECRUITER_INVITES, json={"candidate_id": alpha.id}, headers=headers_a)
    assert own.status_code == 200, own.text
    on_sample = client.post(RECRUITER_INVITES, json={"candidate_id": sample_profile.id}, headers=headers_a)
    assert on_sample.status_code == 200, on_sample.text
    other = client.post(RECRUITER_INVITES, json={"candidate_id": bravo.id}, headers=headers_b)
    assert other.status_code == 200, other.text
    assert client.post(f"{SHORTLIST}/{sample_profile.id}", headers=headers_a).status_code == 200

    # The guest candidate accepts and reviews the guest company.
    alpha_user = db.get(User, alpha.user_id)
    marketplace_service.respond_to_invite(db, alpha_user, own.json()["id"], InviteRespond(status="accepted"))
    bid_service.review_company(db, alpha_user, own.json()["id"], CompanyReviewCreate(rating=4, comment="ok"))

    # Rows that only exist because of guests, on the sides a naive wipe would miss.
    demo_recruiter_note = notify(
        db,
        user_id=demo_recruiter.id,
        type="new_candidate_match",
        title="match",
        entity_type="candidate",
        entity_id=alpha.id,
    )
    db.add(SavedSearch(recruiter_id=recruiter_a.id, name="guest search", query="react"))
    db.add(RecruiterSearch(recruiter_id=recruiter_a.id, query="react", provider="stub", model="m"))
    sessions = db.scalars(select(AssessmentSession).where(AssessmentSession.candidate_id == alpha.id)).all()
    session = sessions[0]
    db.add(AIUsageEvent(purpose="grading", provider="stub", model="m", session_id=session.id, success=True))
    question = db.scalars(select(AssessmentQuestion).where(AssessmentQuestion.session_id == session.id)).first()
    db.add(
        AssessmentAnswer(
            session_id=session.id,
            assessment_question_id=question.id,
            question_bank_id=question.question_bank_id,
            order_index=question.order_index,
            answer_text="an answer",
        )
    )
    db.add(
        IntegrityEvent(
            session_id=session.id,
            candidate_id=alpha.id,
            event_type="tab_switch",
            severity="low",
            occurred_at=session.created_at,
        )
    )
    db.add(AssessmentRetrieval(session_id=session.id, candidate_id=alpha.id, query_text="q"))
    report = db.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == alpha.id))
    assert db.scalar(select(CandidateEmbedding).where(CandidateEmbedding.candidate_id == alpha.id)) is not None
    db.commit()
    assert demo_recruiter_note.id
    return before, sample_profile, alpha, bravo


def guest_user_ids(db):
    return set(db.scalars(select(User.id).where(User.is_booth_guest.is_(True))))


def test_wipe_removes_guests_and_everything_they_own(client, db_session, booth_on):
    from app.booth.wipe import wipe_booth_guests

    before, sample_profile, alpha, bravo = build_event(client, db_session)
    assert len(guest_user_ids(db_session)) == 4
    assert db_session.scalar(select(Invite).where(Invite.candidate_id == sample_profile.id)) is not None
    sample_notes = db_session.scalars(
        select(Notification).where(Notification.user_id == sample_profile.user_id)
    ).all()
    assert sample_notes, "the guest bid on a sample must have notified the sample candidate"

    counts = wipe_booth_guests(db_session, dry_run=False)

    assert counts["users"] == 4
    after = snapshot(db_session)
    # Everything that existed before any visitor is exactly as it was, in every table.
    assert after == before
    assert not guest_user_ids(db_session)
    assert counts["invites"] == 3
    assert counts["company_reviews"] == 1
    assert counts["ai_usage_events"] == 1
    for table in ("notifications", "activity_events", "assessment_sessions", "evaluation_reports"):
        assert counts[table] > 0, table
    # Sample candidates keep their published report and look unchanged.
    sample_report = db_session.scalar(select(EvaluationReport).where(EvaluationReport.candidate_id == sample_profile.id))
    assert sample_report is not None and sample_report.report_json.get("sample") is True


def test_guest_bid_on_sample_and_its_notification_are_removed(client, db_session, booth_on):
    from app.booth.wipe import wipe_booth_guests

    before, sample_profile, alpha, _ = build_event(client, db_session)
    bids = db_session.scalars(select(Invite).where(Invite.candidate_id == sample_profile.id)).all()
    assert len(bids) == 1
    bid_id = bids[0].id
    assert db_session.scalar(select(Notification).where(Notification.entity_id == bid_id)) is not None
    assert db_session.scalar(select(ActivityEvent).where(ActivityEvent.entity_id == bid_id)) is not None

    wipe_booth_guests(db_session, dry_run=False)

    assert db_session.get(CandidateProfile, sample_profile.id) is not None
    assert db_session.scalars(select(Invite).where(Invite.candidate_id == sample_profile.id)).all() == []
    assert db_session.scalars(select(Notification).where(Notification.entity_id == bid_id)).all() == []
    assert db_session.scalars(select(ActivityEvent).where(ActivityEvent.entity_id == bid_id)).all() == []
    assert db_session.scalars(select(ActivityEvent).where(ActivityEvent.actor_user_id.is_not(None))).all() == []
    guests = guest_user_ids(db_session)
    assert not [row for row in db_session.scalars(select(SavedCandidate)) if row.recruiter_id in guests]


def test_dry_run_changes_nothing(client, db_session, booth_on):
    from app.booth.wipe import wipe_booth_guests

    build_event(client, db_session)
    before = snapshot(db_session)
    dry = wipe_booth_guests(db_session, dry_run=True)
    assert snapshot(db_session) == before
    real = wipe_booth_guests(db_session, dry_run=False)
    assert dry == real
    assert wipe_booth_guests(db_session, dry_run=False)["users"] == 0


def test_wipe_leaves_no_orphans_with_foreign_keys_enforced(client, db_session, booth_on):
    from app.booth.wipe import wipe_booth_guests

    build_event(client, db_session)
    db_session.commit()
    db_session.execute(text("PRAGMA foreign_keys=ON"))
    assert db_session.execute(text("PRAGMA foreign_keys")).scalar() == 1
    wipe_booth_guests(db_session, dry_run=False)
    assert db_session.execute(text("PRAGMA foreign_key_check")).all() == []
    # Belt and braces: every FK column resolves, whether or not the engine enforces it.
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            child = fk.parent
            parent = fk.column
            orphans = db_session.execute(
                select(child).where(child.is_not(None), child.not_in(select(parent)))
            ).all()
            assert orphans == [], f"{table.name}.{child.name} -> {parent.table.name}"


def test_wipe_with_no_guests_is_a_noop(client, db_session):
    from app.booth.wipe import wipe_booth_guests

    seed_search_demo_data(db_session)
    seed_demo_accounts(db_session)
    before = snapshot(db_session)
    counts = wipe_booth_guests(db_session, dry_run=False)
    assert sum(counts.values()) == 0
    assert snapshot(db_session) == before


def test_wipe_rolls_back_on_error(client, db_session, booth_on, monkeypatch):
    import app.booth.wipe as wipe_module

    build_event(client, db_session)
    before = snapshot(db_session)
    original = wipe_module.delete

    calls = {"n": 0}

    def flaky(table):
        calls["n"] += 1
        if calls["n"] == 8:
            raise RuntimeError("boom")
        return original(table)

    monkeypatch.setattr(wipe_module, "delete", flaky)
    with pytest.raises(RuntimeError):
        wipe_module.wipe_booth_guests(db_session, dry_run=False)
    monkeypatch.setattr(wipe_module, "delete", original)
    assert snapshot(db_session) == before


class FakeSettings:
    def __init__(self, url):
        self.sqlalchemy_database_url = url


def test_cli_refuses_remote_database(monkeypatch, capsys):
    import app.booth.wipe as wipe_module

    secret_url = "postgresql+psycopg://someuser:s3cretpw@db.example.com:5432/prod"
    monkeypatch.setattr(wipe_module, "get_settings", lambda: FakeSettings(secret_url))
    with pytest.raises(SystemExit) as exit_info:
        wipe_module.main([])
    assert exit_info.value.code not in (0, None)
    output = capsys.readouterr()
    text_out = output.out + output.err
    assert "db.example.com:5432/prod" in text_out
    assert "s3cretpw" not in text_out and "someuser" not in text_out


def test_cli_refuses_when_there_is_no_host(monkeypatch):
    import app.booth.wipe as wipe_module

    monkeypatch.setattr(wipe_module, "get_settings", lambda: FakeSettings("sqlite+pysqlite:///:memory:"))
    with pytest.raises(SystemExit) as exit_info:
        wipe_module.main([])
    assert exit_info.value.code not in (0, None)


def test_cli_local_dry_run_then_real(client, db_session, booth_on, monkeypatch, capsys):
    import app.booth.wipe as wipe_module

    build_event(client, db_session)
    monkeypatch.setattr(
        wipe_module,
        "get_settings",
        lambda: FakeSettings("postgresql+psycopg://user:pw@localhost:5432/hirdup"),
    )
    factory = lambda: db_session  # noqa: E731
    assert wipe_module.main(["--dry-run"], session_factory=factory) == 0
    out = capsys.readouterr().out
    assert "localhost" in out and "dry run: nothing deleted" in out and "users" in out
    assert "pw" not in out.replace("password", "")
    assert guest_user_ids(db_session)

    assert wipe_module.main([], session_factory=factory) == 0
    out = capsys.readouterr().out
    assert "dry run" not in out and "deleted" in out.lower()
    assert not guest_user_ids(db_session)


def test_cli_hosted_needs_flag(client, db_session, monkeypatch, capsys):
    import app.booth.wipe as wipe_module

    monkeypatch.setattr(
        wipe_module, "get_settings", lambda: FakeSettings("postgresql+psycopg://u:p@db.example.com/x")
    )
    assert wipe_module.main(["--yes-hosted", "--dry-run"], session_factory=lambda: db_session) == 0
    assert "db.example.com" in capsys.readouterr().out


def test_cli_unparseable_url_prints_class_name_only(monkeypatch, capsys):
    import app.booth.wipe as wipe_module

    monkeypatch.setattr(wipe_module, "get_settings", lambda: FakeSettings("not a url s3cretpw"))
    assert wipe_module.main([]) == 1
    output = capsys.readouterr()
    text_out = output.out + output.err
    assert "ArgumentError" in text_out and "s3cretpw" not in text_out


@pytest.mark.postgres
def test_wipe_on_postgres_with_enforced_foreign_keys(pg_client, pg_session, booth_on):
    from app.booth.wipe import wipe_booth_guests

    before, *_ = build_event(pg_client, pg_session)
    dry = wipe_booth_guests(pg_session, dry_run=True)
    assert snapshot(pg_session) != before
    real = wipe_booth_guests(pg_session, dry_run=False)
    assert dry == real
    assert snapshot(pg_session) == before
