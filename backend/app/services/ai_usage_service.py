"""Booth AI usage: record real provider calls, enforce the daily call cap.

Everything here is a no-op unless BOOTH_MODE is on. Recording must never break
a user request, so ``record_ai_usage`` swallows every error.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.ai_usage import AIUsageEvent
from app.schemas.booth import BoothUsageResponse

logger = logging.getLogger(__name__)

BUDGET_REACHED_WARNING = "AI budget for today reached; graded by the offline stub."

# Tests point this at the test engine's sessionmaker.
usage_session_factory = SessionLocal


def _booth_on() -> bool:
    return bool(getattr(get_settings(), "booth_mode", False))


def record_ai_usage(
    *,
    purpose: str,
    provider: str,
    model: str,
    success: bool,
    prompt_tokens: int | None = None,
    completion_tokens: int | None = None,
    session_id: str | None = None,
) -> None:
    try:
        if not _booth_on() or provider == "stub" or (purpose or "").startswith("embedding"):
            return
        with usage_session_factory() as db:
            db.add(
                AIUsageEvent(
                    purpose=purpose,
                    provider=provider,
                    model=model,
                    session_id=session_id,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    success=bool(success),
                )
            )
            db.commit()
    except Exception as exc:  # never let bookkeeping break a request
        logger.warning("[AI_USAGE_RECORD_FAILED] %s", exc)


def local_midnight_utc() -> datetime:
    """Start of today on the server's local clock, as an aware UTC datetime."""
    now = datetime.now().astimezone()
    return now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def _today_rows(db: Session, *columns):
    return select(*columns).where(AIUsageEvent.created_at >= local_midnight_utc())


def booth_calls_today(db: Session) -> int:
    query = _today_rows(db, func.count(AIUsageEvent.id)).where(AIUsageEvent.success.is_(True))
    return int(db.scalar(query) or 0)


def booth_ai_budget_reached() -> bool:
    if not _booth_on():
        return False
    try:
        with usage_session_factory() as db:
            return booth_calls_today(db) >= int(get_settings().booth_ai_daily_call_cap)
    except Exception as exc:  # if we cannot count, do not block grading
        logger.warning("[AI_USAGE_COUNT_FAILED] %s", exc)
        return False


def booth_usage_summary(db: Session) -> BoothUsageResponse:
    settings = get_settings()
    total, ok, prompt, completion = db.execute(
        _today_rows(
            db,
            func.count(AIUsageEvent.id),
            func.coalesce(func.sum(case((AIUsageEvent.success.is_(True), 1), else_=0)), 0),
            func.coalesce(func.sum(AIUsageEvent.prompt_tokens), 0),
            func.coalesce(func.sum(AIUsageEvent.completion_tokens), 0),
        )
    ).one()
    calls, failed, prompt, completion = int(ok), int(total) - int(ok), int(prompt), int(completion)
    cost = (
        prompt * float(settings.booth_price_input_per_m)
        + completion * float(settings.booth_price_output_per_m)
    ) / 1_000_000
    cap = int(settings.booth_ai_daily_call_cap)
    return BoothUsageResponse(
        date=datetime.now().astimezone().date().isoformat(),
        calls=calls,
        failed_calls=failed,
        prompt_tokens=prompt,
        completion_tokens=completion,
        estimated_cost_usd=round(cost, 4),
        cap=cap,
        cap_reached=calls >= cap,
    )
