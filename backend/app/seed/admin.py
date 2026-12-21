"""Create or reset an administrator account.

Admins cannot sign up through the API. Run:
    python -m app.seed.admin --email admin@company.com
and enter the password when asked (or set ADMIN_PASSWORD).
"""

import argparse
import getpass
import os

from app.db.session import SessionLocal
from app.services.demo_accounts import seed_admin_account


def main() -> None:
    parser = argparse.ArgumentParser(description="Create or reset a HirdUp administrator.")
    parser.add_argument("--email", default=os.environ.get("ADMIN_EMAIL"), required=False)
    args = parser.parse_args()
    email = args.email or input("Admin email: ").strip()
    password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Admin password (min 8): ")
    if len(password) < 8:
        raise SystemExit("Password must be at least 8 characters.")
    with SessionLocal() as db:
        admin = seed_admin_account(db, email=email, password=password)
    print(f"Administrator ready: {admin.email}")


if __name__ == "__main__":
    main()
