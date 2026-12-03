"""adaptive interviewer follow-up questions

Revision ID: 0010_follow_ups
Revises: 0009_pgvector_384
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_follow_ups"
down_revision: str | None = "0009_pgvector_384"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "assessment_questions",
        sa.Column("kind", sa.String(length=20), nullable=False, server_default="planned"),
    )
    op.add_column(
        "assessment_questions",
        sa.Column(
            "parent_question_id",
            sa.String(length=36),
            sa.ForeignKey("assessment_questions.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("assessment_questions", "parent_question_id")
    op.drop_column("assessment_questions", "kind")
