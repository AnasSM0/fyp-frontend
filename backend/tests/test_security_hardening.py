import pytest
from fastapi.testclient import TestClient

from app.core.config import DEFAULT_JWT_SECRET, Settings, get_settings, validate_runtime_settings
from app.services.code_execution_service import _child_environment, _reject_dangerous_code


@pytest.mark.parametrize(
    "code",
    [
        'import importlib\nimportlib.import_module("o" + "s")',
        "import sys\nsys.modules",
        "from importlib import import_module",
        "import ctypes",
        "import builtins",
        "x = ().__class__.__bases__[0].__subclasses__()",
        "__builtins__['ev' + 'al']('1')",
        "g = getattr\n",
        "def solve():\n    return solve.__globals__",
    ],
)
def test_runner_rejects_known_escape_routes(code: str) -> None:
    assert _reject_dangerous_code(code) is not None


@pytest.mark.parametrize(
    "code",
    [
        "def solve(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n"
        "        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n    return []",
        "import math\nimport collections\nfrom typing import List\n\ndef solve(x: List[int]) -> int:\n    return math.isqrt(len(x))",
        "class Node:\n    def __init__(self, v):\n        self.v = v\n\nclass Child(Node):\n"
        "    def __init__(self, v):\n        super().__init__(v)\n",
        "if __name__ == '__main__':\n    pass",
    ],
)
def test_runner_allows_normal_solutions(code: str) -> None:
    assert _reject_dangerous_code(code) is None


def test_runner_child_environment_drops_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEEPSEEK_API_KEY", "secret-value")
    monkeypatch.setenv("JWT_SECRET_KEY", "secret-value")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@host/db")
    env = _child_environment()
    assert "secret-value" not in env.values()
    assert not {"DEEPSEEK_API_KEY", "JWT_SECRET_KEY", "DATABASE_URL"} & env.keys()


def test_code_runner_is_disabled_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CODE_RUNNER_ENABLED", raising=False)
    monkeypatch.delenv("ENABLE_DEMO_LOGIN", raising=False)
    settings = Settings(_env_file=None)
    assert settings.code_runner_enabled is False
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
        "code_runner_enabled": False,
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
        {"code_runner_enabled": True},
    ],
)
def test_production_refuses_unsafe_settings(overrides: dict[str, object]) -> None:
    with pytest.raises(RuntimeError):
        validate_runtime_settings(_production_settings(**overrides))


def test_development_allows_demo_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VERCEL", raising=False)
    validate_runtime_settings(
        Settings(_env_file=None, app_env="development", enable_demo_login=True, code_runner_enabled=True)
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
