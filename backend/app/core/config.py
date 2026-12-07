import os
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_sqlalchemy_database_url(database_url: str) -> str:
    """Normalize common Postgres URLs to the installed SQLAlchemy psycopg driver."""
    normalized = database_url.strip()
    if normalized.startswith("postgres://"):
        return f"postgresql+psycopg://{normalized[len('postgres://'):]}"
    if normalized.startswith("postgresql://"):
        return f"postgresql+psycopg://{normalized[len('postgresql://'):]}"
    return normalized


DEFAULT_JWT_SECRET = "change-this-local-demo-secret"
# The old subprocess runner is gone: only the isolated Docker runner (or none) can run code.
CODE_RUNNER_BACKENDS = ("docker", "off")


class Settings(BaseSettings):
    app_env: str = "development"
    enable_demo_login: bool = False
    database_url: str = "postgresql+psycopg://xlr8hire:xlr8hire@localhost:5432/xlr8hire"
    jwt_secret_key: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 120
    default_ai_provider: str = "deepseek"
    enable_ai_fallback: bool = True
    ai_onboarding_provider_timeout_ms: int = 1200
    ai_evaluation_provider_timeout_ms: int = 15000
    ai_provider_failure_cooldown_seconds: int = 300
    ai_fast_onboarding_mode: bool = True
    ai_onboarding_skip_unhealthy_providers: bool = True
    ai_onboarding_max_real_provider_attempts: int = 1
    ai_free_tier_mode: bool = False
    batch_evaluation_enabled: bool = True
    evaluation_max_ai_calls_per_report: int = 3
    evaluation_disable_provider_fallback: bool = False
    openrouter_single_model_mode: bool = True
    ai_required_for_evaluation: bool = True
    allow_stub_evaluation: bool = False
    enable_nvidia_fallback: bool = False
    enable_gemini_fallback: bool = True
    report_generation_lock_enabled: bool = True
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-chat"
    deepseek_reasoner_model: str = "deepseek-reasoner"
    deepseek_timeout_ms: int = 15000
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model: str = "qwen/qwen3-next-80b-a3b-instruct:free"
    openrouter_coder_model: str = "qwen/qwen3-coder-480b-a35b-instruct:free"
    openrouter_fallback_model: str = "openai/gpt-oss-120b:free"
    openrouter_app_name: str = "HirdUp"
    openrouter_site_url: str = "http://localhost:3000"
    openrouter_provider_timeout_ms: int = 15000
    openrouter_evaluation_timeout_ms: int = 20000
    openrouter_onboarding_timeout_ms: int = 1500
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash-lite"
    nvidia_api_key: str = ""
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_model: str = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
    # local = fastembed BAAI/bge-small-en-v1.5 (384-d BERT encoder, no API key).
    embedding_provider: str = "local"
    local_embedding_model: str = "BAAI/bge-small-en-v1.5"
    # Model download cache; on Vercel point this at /tmp.
    embedding_cache_dir: str = ""
    enable_live_embedding_calls: bool = False
    gemini_embedding_model: str = "text-embedding-004"
    ai_evaluation_large_payload_warning_chars: int = 20000
    stub_embedding_dimensions: int = 64
    enable_search_text_fallback: bool = True
    rag_dataset_path: str = "backend/data/rag"
    rag_embedding_provider: str = "local"
    rag_embedding_model: str = "deterministic-stub"
    enable_rag_embedding_fallback: bool = True
    enable_rag_assessment: bool = False
    enable_rag_curated_fallback: bool = True
    rag_top_k: int = 8
    rag_min_similarity: float = 0.55
    rag_default_difficulty: str = "intermediate"
    enable_rag_evaluation: bool = True
    enable_rag_evaluation_fallback: bool = True
    rag_evaluation_embedding_mode: str = "local"
    rag_rubric_top_k: int = 5
    # docker: candidate code runs in locked, single-use containers (app/services/sandbox).
    # off: Run Code reports the runner offline and submitted code is scored by the AI only.
    code_runner_backend: Literal["docker", "off"] = "docker"
    # Adaptive interviewer: auto (LangChain+DeepSeek if a key is set, else heuristic) | llm | heuristic | off
    follow_up_mode: str = "auto"
    rate_limit_enabled: bool = True
    # Seed the reviewed-and-generated bank in data/question_bank/*.json as well as the 48 curated questions.
    question_bank_include_generated: bool = True
    follow_up_timeout_seconds: float = 8.0
    redis_url: str = ""
    redis_enabled: bool = False
    redis_report_lock_ttl_seconds: int = 300
    redis_provider_cooldown_default_seconds: int = 300
    # Exhibition booth: one-tap guest accounts. Never allowed in production.
    booth_mode: bool = False
    booth_ai_daily_call_cap: int = 800
    booth_price_input_per_m: float = 0.28
    booth_price_output_per_m: float = 0.42
    cors_origins: Annotated[str, Field(description="Comma-separated allowed origins")] = (
        "http://localhost:3000"
    )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_production(self) -> bool:
        # Vercel sets VERCEL=1 on every deployment, so a hosted build counts as
        # production even if APP_ENV was forgotten.
        return self.app_env.strip().lower() == "production" or bool(os.environ.get("VERCEL"))

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_sqlalchemy_database_url(self.database_url)


def validate_runtime_settings(settings: Settings) -> None:
    """Refuse to start a production API with demo-only security settings."""
    if not settings.is_production:
        return
    problems: list[str] = []
    if settings.jwt_secret_key == DEFAULT_JWT_SECRET or len(settings.jwt_secret_key) < 32:
        problems.append("JWT_SECRET_KEY must be set to a unique value of at least 32 characters")
    if settings.enable_demo_login:
        problems.append("ENABLE_DEMO_LOGIN must be false")
    if settings.booth_mode:
        problems.append("BOOTH_MODE must be false")
    if settings.code_runner_backend not in CODE_RUNNER_BACKENDS:
        problems.append(f"CODE_RUNNER_BACKEND must be one of {', '.join(CODE_RUNNER_BACKENDS)}")
    if problems:
        raise RuntimeError("Unsafe production settings: " + "; ".join(problems))


@lru_cache
def get_settings() -> Settings:
    return Settings()
