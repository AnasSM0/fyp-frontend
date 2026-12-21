import pytest
from fastapi.testclient import TestClient

from app.core.config import DEFAULT_JWT_SECRET, Settings, get_settings, validate_runtime_settings


def test_demo_login_is_disabled_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ENABLE_DEMO_LOGIN", raising=False)
    settings = Settings(_env_file=None)
    assert settings.enable_demo_login is False


def test_demo_login_returns_404_when_disabled(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "enable_demo_login", False)
    response = client.post("/auth/demo-login", json={"role": "candidate"})
    assert response.status_code == 404


def _production_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "app_env": "production",
        "jwt_secret_key": "x" * 48,
        "enable_demo_login": False,
        "code_runner_backend": "docker",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def test_production_accepts_safe_settings() -> None:
    validate_runtime_settings(_production_settings())


@pytest.mark.parametrize(
    "overrides",
    [
        {"jwt_secret_key": DEFAULT_JWT_SECRET},
        {"jwt_secret_key": "short"},
        {"enable_demo_login": True},
    ],
)
def test_production_refuses_unsafe_settings(overrides: dict[str, object]) -> None:
    with pytest.raises(RuntimeError):
        validate_runtime_settings(_production_settings(**overrides))


def test_development_allows_demo_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VERCEL", raising=False)
    validate_runtime_settings(
        Settings(_env_file=None, app_env="development", enable_demo_login=True, code_runner_backend="docker")
    )


def test_profile_save_without_visibility_keeps_profile_published(client: TestClient) -> None:
    signup = client.post(
        "/auth/signup",
        json={"email": "partial-update@example.com", "password": "password123", "role": "candidate"},
    )
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}
    created = client.put(
        "/profiles/candidate/me",
        json={"full_name": "Partial Update", "gpa": 3.2, "profile_visibility": True},
        headers=headers,
    )
    assert created.status_code == 200

    updated = client.put("/profiles/candidate/me", json={"university": "MAJU"}, headers=headers)

    assert updated.status_code == 200
    assert updated.json()["profile_visibility"] is True
    assert updated.json()["full_name"] == "Partial Update"
    assert updated.json()["university"] == "MAJU"


def test_production_ignores_client_selected_ai_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import ai_provider_factory

    production = _production_settings(default_ai_provider="deepseek", deepseek_api_key="test-key")
    monkeypatch.setattr(ai_provider_factory, "get_settings", lambda: production)
    provider = ai_provider_factory.build_ai_provider("stub")
    assert provider.requested_provider == "deepseek"
