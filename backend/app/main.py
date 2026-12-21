from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    admin,
    activity,
    ai,
    assessments,
    auth,
    booth,
    embeddings,
    evaluations,
    health,
    integrity,
    invites,
    leaderboard,
    notifications,
    recommendations,
    onboarding,
    profiles,
    recruiter_marketplace,
    saved_candidates,
    search,
)
from app.core.config import get_settings, validate_runtime_settings
from app.core.rate_limit import RateLimitMiddleware
from app.services.code_execution_service import start_code_runner_warm_up

settings = get_settings()
validate_runtime_settings(settings)


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Background thread: a stopped or slow Docker never delays or fails startup.
    start_code_runner_warm_up()
    yield


app = FastAPI(
    lifespan=lifespan,
    title="HirdUp Backend",
    description="Phase 1 FastAPI foundation for the HirdUp AI reverse hiring marketplace.",
    version="0.1.0",
)

app.add_middleware(RateLimitMiddleware, enabled=settings.rate_limit_enabled)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(booth.router)
app.include_router(ai.router)
app.include_router(onboarding.router)
app.include_router(profiles.router)
app.include_router(assessments.router)
app.include_router(assessments.api_v1_router)
app.include_router(evaluations.router)
app.include_router(integrity.router)
app.include_router(embeddings.router)
app.include_router(search.router)
app.include_router(saved_candidates.router)
app.include_router(invites.router)
app.include_router(activity.router)
app.include_router(recruiter_marketplace.recruiter_router)
app.include_router(recruiter_marketplace.candidate_router)
app.include_router(leaderboard.recruiter_router)
app.include_router(leaderboard.candidate_router)
app.include_router(recommendations.router)
app.include_router(notifications.router)
app.include_router(admin.router)
