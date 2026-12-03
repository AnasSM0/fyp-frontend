"""saved searches and recruiter hiring preferences

Revision ID: 0012_recommendations
Revises: 0011_verified_skills
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_recommendations"
down_revision: str | None = "0011_verified_skills"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "saved_searches",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("recruiter_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("filters", sa.JSON(), nullable=False),
        sa.Column("alerts_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_saved_searches_recruiter_id", "saved_searches", ["recruiter_id"])
    op.add_column("company_profiles", sa.Column("preferred_roles", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("company_profiles", sa.Column("preferred_skills", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("company_profiles", sa.Column("min_verified_score", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("company_profiles", "min_verified_score")
    op.drop_column("company_profiles", "preferred_skills")
    op.drop_column("company_profiles", "preferred_roles")
    op.drop_index("ix_saved_searches_recruiter_id", table_name="saved_searches")
    op.drop_table("saved_searches")
