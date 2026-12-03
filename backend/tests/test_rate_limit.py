from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.rate_limit import RateLimitMiddleware


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(RateLimitMiddleware, enabled=True)

    @app.post("/auth/login")
    def login() -> dict:
        return {"ok": True}

    @app.get("/health")
    def health() -> dict:
        return {"ok": True}

    return app


def test_auth_is_limited_per_client_and_other_routes_are_not() -> None:
    client = TestClient(_app())
    codes = [client.post("/auth/login").status_code for _ in range(31)]
    assert codes[:30] == [200] * 30 and codes[30] == 429
    blocked = client.post("/auth/login")
    assert blocked.status_code == 429 and int(blocked.headers["Retry-After"]) > 0
    assert all(client.get("/health").status_code == 200 for _ in range(30))
    other_client = client.post("/auth/login", headers={"x-forwarded-for": "203.0.113.9"})
    assert other_client.status_code == 200
