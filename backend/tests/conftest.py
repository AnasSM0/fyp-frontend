import os

# Local-demo features are off by default; the suite exercises them explicitly.
# Never touch Docker from the default suite: tests that need the runner fake the
# executor and switch the backend to "docker" themselves; real runs are -m docker.
os.environ.setdefault("CODE_RUNNER_BACKEND", "off")
os.environ.setdefault("ENABLE_DEMO_LOGIN", "true")
# Legacy tests assume a fixed question plan; adaptive follow-ups are tested explicitly.
os.environ.setdefault("FOLLOW_UP_MODE", "off")
# Rate limits are tested on their own app instance.
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
# Legacy selection tests assume the 48 curated questions; the full bank is tested explicitly.
os.environ.setdefault("QUESTION_BANK_INCLUDE_GENERATED", "false")
# Never download an embedding model in the default suite.
os.environ.setdefault("EMBEDDING_PROVIDER", "stub")
os.environ.setdefault("RAG_EMBEDDING_PROVIDER", "stub")

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.services.ai_provider_health import reset_provider_health


@pytest.fixture(autouse=True)
def clean_provider_health():
    reset_provider_health()
    yield
    reset_provider_health()


@pytest.fixture()
def db_session() -> Session:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(db_session: Session) -> TestClient:
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Postgres lane (pytest -m postgres): a throwaway database migrated with alembic.
# ---------------------------------------------------------------------------

POSTGRES_ADMIN_URL = os.environ.get(
    "TEST_POSTGRES_ADMIN_URL", "postgresql+psycopg://xlr8hire:xlr8hire@localhost:5432/xlr8hire"
)
POSTGRES_TEST_DB = "hirdup_test"


@pytest.fixture(scope="session")
def pg_engine():
    import subprocess
    import sys
    from pathlib import Path

    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    admin = create_engine(POSTGRES_ADMIN_URL, isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as conn:
            conn.execute(text(f"DROP DATABASE IF EXISTS {POSTGRES_TEST_DB} WITH (FORCE)"))
            conn.execute(text(f"CREATE DATABASE {POSTGRES_TEST_DB}"))
    except Exception as exc:  # pragma: no cover - environment dependent
        pytest.skip(f"Docker PostgreSQL not reachable: {exc}")

    test_url = make_url(POSTGRES_ADMIN_URL).set(database=POSTGRES_TEST_DB).render_as_string(hide_password=False)
    backend_dir = Path(__file__).resolve().parents[1]
    migrate = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=backend_dir,
        env={**os.environ, "DATABASE_URL": test_url},
        capture_output=True,
        text=True,
    )
    assert migrate.returncode == 0, migrate.stderr[-2000:]

    engine = create_engine(test_url)
    yield engine
    engine.dispose()
    with admin.connect() as conn:
        conn.execute(text(f"DROP DATABASE IF EXISTS {POSTGRES_TEST_DB} WITH (FORCE)"))
    admin.dispose()


@pytest.fixture()
def pg_session(pg_engine) -> Session:
    from sqlalchemy import text

    SessionLocal = sessionmaker(bind=pg_engine, autocommit=False, autoflush=False)
    db = SessionLocal()
    try:
        yield db
    finally:
        db.rollback()
        db.close()
        tables = [table.name for table in Base.metadata.sorted_tables]
        with pg_engine.begin() as conn:
            conn.execute(text(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE"))


@pytest.fixture()
def pg_client(pg_session: Session) -> TestClient:
    def override_get_db():
        yield pg_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
