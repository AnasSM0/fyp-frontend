"""fixed-width pgvector columns with HNSW cosine indexes for real embeddings

Revision ID: 0009_pgvector_384
Revises: 0008_gpa_scale
Create Date: 2026-12-03

Existing vectors are 64-d stub hashes. They cannot be cast to vector(384), and
they carry no meaning, so they are cleared here. Rebuild them afterwards with:
    python -m app.seed.rebuild_embeddings
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0009_pgvector_384"
down_revision: str | None = "0008_gpa_scale"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DIMENSIONS = 384


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    op.execute("DELETE FROM candidate_embeddings")
    op.execute(
        "UPDATE rag_documents SET embedding = NULL, embedding_json = '[]'::json, "
        "embedding_provider = NULL, embedding_model = NULL, embedding_dimensions = NULL, fallback_used = false"
    )
    op.execute(f"ALTER TABLE candidate_embeddings ALTER COLUMN embedding TYPE vector({DIMENSIONS})")
    op.execute(f"ALTER TABLE rag_documents ALTER COLUMN embedding TYPE vector({DIMENSIONS})")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_candidate_embeddings_embedding_hnsw "
        "ON candidate_embeddings USING hnsw (embedding vector_cosine_ops)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_rag_documents_embedding_hnsw "
        "ON rag_documents USING hnsw (embedding vector_cosine_ops)"
    )


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    op.execute("DROP INDEX IF EXISTS ix_rag_documents_embedding_hnsw")
    op.execute("DROP INDEX IF EXISTS ix_candidate_embeddings_embedding_hnsw")
    op.execute("ALTER TABLE rag_documents ALTER COLUMN embedding TYPE vector")
    op.execute("ALTER TABLE candidate_embeddings ALTER COLUMN embedding TYPE vector")
