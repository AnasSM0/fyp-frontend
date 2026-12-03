"""gpa scale for the 70/30 verified score

Revision ID: 0008_gpa_scale
Revises: 0007_rag_documents
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_gpa_scale"
down_revision: str | None = "0007_rag_documents"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("candidate_profiles", sa.Column("gpa_scale", sa.Float(), nullable=True))
    # Keep the old implicit rule for existing rows: <= 4 meant a 4-point scale,
    # anything else up to 10 meant a 10-point scale. Candidates can correct it.
    op.execute(
        "UPDATE candidate_profiles SET gpa_scale = CASE "
        "WHEN gpa <= 4.0 THEN 4.0 ELSE 10.0 END WHERE gpa IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column("candidate_profiles", "gpa_scale")
