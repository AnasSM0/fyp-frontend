from typing import Any

from sqlalchemy import JSON
from sqlalchemy.types import TypeDecorator

try:
    from pgvector.sqlalchemy import Vector as PgVector
except Exception:  # pragma: no cover - optional dependency fallback
    PgVector = None


# Column width of the pgvector columns (migration 0009). Must equal the live
# embedding model's output (BAAI/bge-small-en-v1.5 -> 384).
PGVECTOR_DIMENSIONS = 384


def pgvector_value(vector: list[float] | None) -> list[float] | None:
    """Value for a vector(384) column. Vectors of another width (for example a
    64-d stub fallback) stay in the JSON column only, or the insert would fail."""
    if vector is None or len(vector) != PGVECTOR_DIMENSIONS:
        return None
    return vector


class FlexibleVector(TypeDecorator):
    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            if PgVector is None:
                # Falling back to JSON here sends vectors as ::JSON and reads them
                # back as text, which breaks every insert and search. Fail loudly.
                raise RuntimeError("The pgvector package is required on PostgreSQL (pip install pgvector).")
            return dialect.type_descriptor(PgVector())
        return dialect.type_descriptor(JSON())

    def process_bind_param(self, value: Any, dialect):
        if value is None:
            return None
        return [float(item) for item in value]

    def process_result_value(self, value: Any, dialect):
        if value is None:
            return None
        return [float(item) for item in value]
