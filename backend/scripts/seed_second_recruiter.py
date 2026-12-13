"""Seed a second demo recruiter for the defense demo (DEFENSE_DECK slide 15, step 7).

The anonymity step needs a recruiter who has NOT bid, to show that the candidate's
name stays hidden from them. Idempotent: safe to run on every start.
"""

from __future__ import annotations

import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db.session import SessionLocal
from app.models.profile import CompanyProfile
from app.services.demo_accounts import DEMO_PASSWORD, ensure_user

SECOND_RECRUITER_EMAIL = "recruiter2@xlr8hire.demo"


def seed_second_recruiter() -> None:
    with SessionLocal() as db:
        recruiter = ensure_user(db, SECOND_RECRUITER_EMAIL, "recruiter", DEMO_PASSWORD)
        company = recruiter.company_profile
        if company is None:
            company = CompanyProfile(user_id=recruiter.id)
            db.add(company)
            db.flush()
        company.company_name = "Northwind Labs"
        company.recruiter_name = "Second Recruiter"
        company.website = "https://northwind.demo"
        company.industry = "Software"
        company.company_size = "51-200"
        company.role_title = "Talent Partner"
        db.commit()
    print(f"Seeded second recruiter: {SECOND_RECRUITER_EMAIL} (same password as the other demo accounts)")


if __name__ == "__main__":
    seed_second_recruiter()
