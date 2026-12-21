"""booth mode guest flags

Revision ID: 0014_booth_mode
Revises: 0013_marketplace_bids
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014_booth_mode"
down_revision: str | None = "0013_marketplace_bids"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_booth_guest", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("users", sa.Column("booth_visit_id", sa.String(length=64), nullable=True))
    op.create_index("ix_users_is_booth_guest", "users", ["is_booth_guest"])
    op.create_index("ix_users_booth_visit_id", "users", ["booth_visit_id"])


def downgrade() -> None:
    op.drop_index("ix_users_booth_visit_id", table_name="users")
    op.drop_index("ix_users_is_booth_guest", table_name="users")
    op.drop_column("users", "booth_visit_id")
    op.drop_column("users", "is_booth_guest")
