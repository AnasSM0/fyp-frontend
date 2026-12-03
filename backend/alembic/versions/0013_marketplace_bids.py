"""bid terms, pre-bid anonymity, notifications, company reviews

Revision ID: 0013_marketplace_bids
Revises: 0012_recommendations
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_marketplace_bids"
down_revision: str | None = "0012_recommendations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("invites", sa.Column("salary_min", sa.Integer(), nullable=True))
    op.add_column("invites", sa.Column("salary_max", sa.Integer(), nullable=True))
    op.add_column("invites", sa.Column("currency", sa.String(length=8), nullable=True))
    op.add_column("invites", sa.Column("perks", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("invites", sa.Column("interview_confirmed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "candidate_profiles",
        sa.Column("anonymous_until_bid", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "notifications",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(length=60), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False, server_default=""),
        sa.Column("entity_type", sa.String(length=40), nullable=True),
        sa.Column("entity_id", sa.String(length=36), nullable=True),
        sa.Column("link", sa.String(length=300), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])
    op.create_index("ix_notifications_read_at", "notifications", ["read_at"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])
    op.create_table(
        "company_reviews",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("invite_id", sa.String(length=36), sa.ForeignKey("invites.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("recruiter_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_id", sa.String(length=36), sa.ForeignKey("candidate_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_company_reviews_recruiter_id", "company_reviews", ["recruiter_id"])
    op.create_index("ix_company_reviews_candidate_id", "company_reviews", ["candidate_id"])


def downgrade() -> None:
    op.drop_table("company_reviews")
    op.drop_table("notifications")
    op.drop_column("candidate_profiles", "anonymous_until_bid")
    for column in ("interview_confirmed_at", "perks", "currency", "salary_max", "salary_min"):
        op.drop_column("invites", column)
