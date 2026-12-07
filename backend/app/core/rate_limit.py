"""Small in-process rate limiter for the endpoints that cost money or protect
accounts (auth, AI generation, code execution).

Sliding window per client and rule. The client key is the bearer token when
present (one user), otherwise the IP. In-process state is enough for the
demo's single instance; with Redis enabled the same counters could move there.
"""

from __future__ import annotations

import re
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from threading import Lock

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse


@dataclass(frozen=True)
class Rule:
    name: str
    method: str
    pattern: re.Pattern
    limit: int
    window_seconds: int


RULES: tuple[Rule, ...] = (
    # 30/min per IP: shared campus NAT must not lock out a class signing up together.
    Rule("auth", "POST", re.compile(r"^/auth/(login|signup|demo-login)$|^/booth/guest$"), 30, 60),
    Rule("ai_generate", "POST", re.compile(r"^/evaluations/sessions/[^/]+/generate$|^/api/v1/assessment/sessions/[^/]+/submit$"), 6, 60),
    Rule("ai_chat", "POST", re.compile(r"^/ai/|^/onboarding/resume/parse$|^/evaluations/reports/[^/]+/coach$"), 20, 60),
    Rule("run_code", "POST", re.compile(r"/run-code$"), 20, 60),
    Rule("answers", "POST", re.compile(r"^/assessments/sessions/[^/]+/answers$"), 60, 60),
)


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, enabled: bool = True):
        super().__init__(app)
        self.enabled = enabled
        self.hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self.lock = Lock()

    @staticmethod
    def client_key(request: Request) -> str:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer ") and len(auth) > 20:
            return "token:" + auth[-24:]
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        return "ip:" + (forwarded or (request.client.host if request.client else "unknown"))

    async def dispatch(self, request: Request, call_next):
        if not self.enabled:
            return await call_next(request)
        rule = next(
            (item for item in RULES if item.method == request.method and item.pattern.search(request.url.path)),
            None,
        )
        if rule is None:
            return await call_next(request)
        key = (rule.name, self.client_key(request))
        now = time.monotonic()
        with self.lock:
            window = self.hits[key]
            while window and now - window[0] > rule.window_seconds:
                window.popleft()
            if len(window) >= rule.limit:
                retry_after = int(rule.window_seconds - (now - window[0])) + 1
                return JSONResponse(
                    {"detail": f"Too many requests. Try again in {retry_after} seconds."},
                    status_code=429,
                    headers={"Retry-After": str(retry_after)},
                )
            window.append(now)
        return await call_next(request)
