"""assessment-derived verified skills on candidate profiles

Revision ID: 0011_verified_skills
Revises: 0010_follow_ups
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_verified_skills"
down_revision: str | None = "0010_follow_ups"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "candidate_profiles",
        sa.Column("verified_skills", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
    )


def downgrade() -> None:
    op.drop_column("candidate_profiles", "verified_skills")
