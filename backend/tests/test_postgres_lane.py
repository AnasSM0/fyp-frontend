"""Checks that only make sense on real PostgreSQL/pgvector (run with: pytest -m postgres)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text

pytestmark = pytest.mark.postgres


def test_migrations_reach_head_with_pgvector(pg_engine) -> None:
    with pg_engine.connect() as conn:
        assert conn.execute(text("select extname from pg_extension where extname = 'vector'")).scalar() == "vector"
        head = conn.execute(text("select version_num from alembic_version")).scalar()
    assert head.startswith("00")
    columns = {column["name"] for column in inspect(pg_engine).get_columns("candidate_profiles")}
    assert "gpa_scale" in columns


def test_candidate_profile_round_trip_on_postgres(pg_client: TestClient) -> None:
    signup = pg_client.post(
        "/auth/signup", json={"email": "pg-lane@example.com", "password": "password123", "role": "candidate"}
    )
    assert signup.status_code == 201
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}
    saved = pg_client.put(
        "/profiles/candidate/me", json={"full_name": "PG Lane", "gpa": 3.4, "gpa_scale": 4.0}, headers=headers
    )
    assert saved.status_code == 200
    assert saved.json()["gpa_scale"] == 4.0
