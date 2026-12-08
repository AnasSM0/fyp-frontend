"""After-event wipe: delete every booth-guest user and everything that points at one.

Run as ``python -m app.booth.wipe [--dry-run] [--yes-hosted]``.

"Owned by a guest" means a row that points at a guest from EITHER side: a bid a
guest recruiter sent to a seeded sample candidate, and the notification that bid
caused for the sample, go too. Demo accounts and the seeded samples end up exactly
as they were before any visitor. Global content (question_bank, rag_documents)
and non-guest users are never touched.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable, Sequence

from sqlalchemy import delete, or_, select, union
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.ai_usage import AIUsageEvent
from app.models.assessment import AssessmentAnswer, AssessmentQuestion, AssessmentSession
from app.models.evaluation import EvaluationReport
from app.models.integrity import IntegrityEvent
from app.models.marketplace import ActivityEvent, CompanyReview, Invite, Notification, SavedCandidate
from app.models.profile import CandidateProfile, CompanyProfile
from app.models.rag import AssessmentRetrieval
from app.models.semantic import CandidateEmbedding, RecruiterSearch, SavedSearch
from app.models.user import User

LOCAL_HOSTS = {"127.0.0.1", "localhost"}


def _guest_ids():
    """Subqueries naming everything a guest owns. Evaluated lazily, so each delete
    below must run before the rows it is keyed on are removed."""
    users = select(User.id).where(User.is_booth_guest.is_(True))
    profiles = select(CandidateProfile.id).where(CandidateProfile.user_id.in_(users))
    companies = select(CompanyProfile.id).where(CompanyProfile.user_id.in_(users))
    sessions = select(AssessmentSession.id).where(AssessmentSession.candidate_id.in_(profiles))
    reports = select(EvaluationReport.id).where(
        or_(EvaluationReport.candidate_id.in_(profiles), EvaluationReport.session_id.in_(sessions))
    )
    invites = select(Invite.id).where(
        or_(
            Invite.recruiter_id.in_(users),
            Invite.candidate_id.in_(profiles),
            Invite.company_id.in_(companies),
        )
    )
    return users, profiles, companies, sessions, reports, invites


def wipe_booth_guests(db: Session, *, dry_run: bool) -> dict[str, int]:
    """Delete every booth guest and everything they own, in one transaction.

    Returns the number of rows deleted per table. With ``dry_run`` the same
    deletes run and are rolled back, so the counts are real and nothing changes.
    Any error rolls back and re-raises.
    """
    users, profiles, companies, sessions, reports, invites = _guest_ids()
    counts: dict[str, int] = {}

    def run(table, *conditions) -> None:
        result = db.execute(delete(table).where(or_(*conditions)))
        counts[table.__tablename__] = int(result.rowcount or 0)

    try:
        db.rollback()  # start from a clean transaction
        # Rows with no foreign key that name a guest only through entity ids / user ids.
        entity_ids = union(invites, profiles, companies, sessions, reports, users)
        run(Notification, Notification.user_id.in_(users), Notification.entity_id.in_(entity_ids))
        run(
            ActivityEvent,
            ActivityEvent.user_id.in_(users),
            ActivityEvent.actor_user_id.in_(users),
            ActivityEvent.entity_id.in_(entity_ids),
        )
        run(
            CompanyReview,
            CompanyReview.recruiter_id.in_(users),
            CompanyReview.candidate_id.in_(profiles),
            CompanyReview.invite_id.in_(invites),
        )
        run(SavedCandidate, SavedCandidate.recruiter_id.in_(users), SavedCandidate.candidate_id.in_(profiles))
        run(SavedSearch, SavedSearch.recruiter_id.in_(users))
        run(RecruiterSearch, RecruiterSearch.recruiter_id.in_(users))
        run(
            Invite,
            Invite.recruiter_id.in_(users),
            Invite.candidate_id.in_(profiles),
            Invite.company_id.in_(companies),
        )
        run(AIUsageEvent, AIUsageEvent.session_id.in_(sessions))
        run(
            CandidateEmbedding,
            CandidateEmbedding.candidate_id.in_(profiles),
            CandidateEmbedding.report_id.in_(reports),
        )
        run(AssessmentRetrieval, AssessmentRetrieval.candidate_id.in_(profiles), AssessmentRetrieval.session_id.in_(sessions))
        run(IntegrityEvent, IntegrityEvent.candidate_id.in_(profiles), IntegrityEvent.session_id.in_(sessions))
        run(AssessmentAnswer, AssessmentAnswer.session_id.in_(sessions))
        run(AssessmentQuestion, AssessmentQuestion.session_id.in_(sessions))
        run(EvaluationReport, EvaluationReport.candidate_id.in_(profiles), EvaluationReport.session_id.in_(sessions))
        run(AssessmentSession, AssessmentSession.candidate_id.in_(profiles))
        run(CandidateProfile, CandidateProfile.user_id.in_(users))
        run(CompanyProfile, CompanyProfile.user_id.in_(users))
        run(User, User.is_booth_guest.is_(True))
    except Exception:
        db.rollback()
        raise
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return counts


def _refuse(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(2)


def main(argv: Sequence[str] | None = None, *, session_factory: Callable[[], Session] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.booth.wipe",
        description="Delete every booth guest and everything they own.",
    )
    parser.add_argument("--dry-run", action="store_true", help="count what would be deleted, change nothing")
    parser.add_argument(
        "--yes-hosted",
        action="store_true",
        help="allow a database whose host is not 127.0.0.1 or localhost",
    )
    args = parser.parse_args(argv)

    # Only host:port/database is ever printed: never the user, password or the full URL.
    try:
        url = make_url(get_settings().sqlalchemy_database_url)
    except Exception as exc:
        # Class name only: a parse error message can quote the URL.
        print(f"Cannot read the database URL ({type(exc).__name__}). Nothing was deleted.", file=sys.stderr)
        return 1
    host = url.host
    target = f"{host or '(none)'}:{url.port or '(default)'}/{url.database or '(none)'}"
    if host not in LOCAL_HOSTS and not args.yes_hosted:
        _refuse(
            f"Refusing to wipe: database is {target}, host is not 127.0.0.1 or localhost. "
            "Pass --yes-hosted only if you really mean this database."
        )
    print(f"Database: {target}")

    if session_factory is None:
        from app.db.session import SessionLocal

        session_factory = SessionLocal
    db = session_factory()
    try:
        counts = wipe_booth_guests(db, dry_run=args.dry_run)
    except Exception as exc:
        # Class name only: driver messages can echo connection details.
        print(f"Wipe failed and was rolled back ({type(exc).__name__}). Nothing was deleted.", file=sys.stderr)
        return 1
    finally:
        db.close()

    for table, count in counts.items():
        print(f"  {table}: {count}")
    total = sum(counts.values())
    if args.dry_run:
        print(f"Would delete {total} rows ({counts['users']} booth guests).")
        print("dry run: nothing deleted")
    else:
        print(f"Deleted {total} rows across {len(counts)} tables, including {counts['users']} booth guests.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
