"""Admin module: role guard, user management, monitoring and audit logging (SRS 4.7)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.marketplace import ActivityEvent
from app.models.user import User
from app.services.demo_accounts import DEMO_ADMIN_EMAIL, DEMO_PASSWORD, seed_admin_account

ADMIN_GETS = [
    "/api/v1/admin/overview",
    "/api/v1/admin/users",
    "/api/v1/admin/assessments",
    "/api/v1/admin/rankings",
    "/api/v1/admin/searches",
    "/api/v1/admin/activity",
]


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def signup(client: TestClient, email: str, role: str) -> dict:
    response = client.post(
        "/auth/signup",
        json={"email": email, "password": "password123", "role": role},
    )
    assert response.status_code == 201, response.text
    return response.json()


def admin_token(client: TestClient, db_session: Session) -> str:
    seed_admin_account(db_session)
    response = client.post(
        "/auth/login", json={"email": DEMO_ADMIN_EMAIL, "password": DEMO_PASSWORD}
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["role"] == "admin"
    return response.json()["access_token"]


def test_signup_rejects_admin_role(client: TestClient) -> None:
    response = client.post(
        "/auth/signup",
        json={"email": "sneaky@example.com", "password": "password123", "role": "admin"},
    )
    assert response.status_code == 422


@pytest.mark.parametrize("path", ADMIN_GETS)
def test_admin_routes_need_token(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 401


@pytest.mark.parametrize("role", ["candidate", "recruiter"])
def test_admin_routes_forbidden_for_other_roles(client: TestClient, role: str) -> None:
    token = signup(client, f"{role}-noadmin@example.com", role)["access_token"]
    for path in ADMIN_GETS:
        response = client.get(path, headers=auth_header(token))
        assert response.status_code == 403, path
    target = signup(client, f"{role}-target@example.com", "candidate")["user"]["id"]
    response = client.patch(
        f"/api/v1/admin/users/{target}/status",
        json={"is_active": False},
        headers=auth_header(token),
    )
    assert response.status_code == 403


def test_admin_can_read_every_monitoring_view(client: TestClient, db_session: Session) -> None:
    signup(client, "student-a@example.com", "candidate")
    signup(client, "company-a@example.com", "recruiter")
    token = admin_token(client, db_session)

    overview = client.get("/api/v1/admin/overview", headers=auth_header(token))
    assert overview.status_code == 200
    body = overview.json()
    assert body["users"]["candidate"] == 1
    assert body["users"]["recruiter"] == 1
    assert body["users"]["admin"] == 1

    for path in ADMIN_GETS[1:]:
        response = client.get(path, headers=auth_header(token))
        assert response.status_code == 200, path
        assert "items" in response.json()

    users = client.get("/api/v1/admin/users?role=candidate", headers=auth_header(token)).json()
    assert [u["email"] for u in users["items"]] == ["student-a@example.com"]


def test_admin_disables_and_enables_user_with_audit_log(
    client: TestClient, db_session: Session
) -> None:
    student = signup(client, "disable-me@example.com", "candidate")
    token = admin_token(client, db_session)

    response = client.patch(
        f"/api/v1/admin/users/{student['user']['id']}/status",
        json={"is_active": False, "reason": "test"},
        headers=auth_header(token),
    )
    assert response.status_code == 200
    assert response.json()["is_active"] is False

    # Disabled account: old token stops working and login is refused.
    me = client.get("/auth/me", headers=auth_header(student["access_token"]))
    assert me.status_code == 401
    login = client.post(
        "/auth/login", json={"email": "disable-me@example.com", "password": "password123"}
    )
    assert login.status_code == 403

    response = client.patch(
        f"/api/v1/admin/users/{student['user']['id']}/status",
        json={"is_active": True},
        headers=auth_header(token),
    )
    assert response.status_code == 200
    login = client.post(
        "/auth/login", json={"email": "disable-me@example.com", "password": "password123"}
    )
    assert login.status_code == 200

    events = db_session.scalars(
        select(ActivityEvent).where(ActivityEvent.event_type.like("admin.%"))
    ).all()
    assert sorted(e.event_type for e in events) == ["admin.user_disabled", "admin.user_enabled"]
    assert all(e.user_id == student["user"]["id"] for e in events)

    log = client.get("/api/v1/admin/activity?admin_only=true", headers=auth_header(token)).json()
    assert len(log["items"]) == 2
    assert log["items"][0]["actor_email"] == DEMO_ADMIN_EMAIL


def test_admin_cannot_disable_admin_accounts(client: TestClient, db_session: Session) -> None:
    token = admin_token(client, db_session)
    admin = db_session.scalar(select(User).where(User.email == DEMO_ADMIN_EMAIL))
    response = client.patch(
        f"/api/v1/admin/users/{admin.id}/status",
        json={"is_active": False},
        headers=auth_header(token),
    )
    assert response.status_code == 409


def test_admin_status_unknown_user_is_404(client: TestClient, db_session: Session) -> None:
    token = admin_token(client, db_session)
    response = client.patch(
        "/api/v1/admin/users/does-not-exist/status",
        json={"is_active": False},
        headers=auth_header(token),
    )
    assert response.status_code == 404


def test_demo_login_admin(client: TestClient) -> None:
    response = client.post("/auth/demo-login", json={"role": "admin"})
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "admin"
