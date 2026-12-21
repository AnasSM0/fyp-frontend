"""The assessment API's view of the code runner (``app.services.sandbox``).

A question is runnable when ``scoring_rubric["execution"]`` parses as an execution
spec; anything else (no config, the old subprocess-runner format) is graded by the
AI. Hidden tests, reference solutions and the SQL schema never leave this module in
anything bound for a browser: the public payload comes from ``spec.public_view``,
Run Code only ever runs the spec's examples, and a submit stores only counts and
per-test pass/fail (``hidden_tests_record``).
"""
from __future__ import annotations

import logging
import threading
from typing import Any

from fastapi import HTTPException, status

from app.core.config import get_settings
from app.models.assessment import AssessmentQuestion
from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services.sandbox import docker_runner, executor, sql_runner
from app.services.sandbox.spec import ExecutionSpec, SpecError, parse_execution_spec, public_view

logger = logging.getLogger(__name__)

# A submit waits at most this long for its hidden tests (queue wait included);
# past it the tests count as not run and the report retries them.
SUBMIT_BUDGET_S = 15.0
AI_GRADED_REASON = "Graded by the AI against the rubric"
RUNNER_OFFLINE_MESSAGE = "Code runner offline: code is not run on this server."
TESTS_NOT_RUN_NOTE = "Tests could not be run"

# executor statuses -> what a submit stores. A timeout, or an error after the code
# ran (runtime_ms > 0), is the code's doing: failed, counting what passed. Busy and
# offline are never the candidate's: not run, whatever their runtime. Docker going
# away mid-run arrives here as an explicit "offline" (the runner probes the daemon
# before blaming the code), never as an error. An "error" from before anything ran
# (runtime_ms == 0: a bad spec, SQL setup failing, a surprise in the runner) is not
# the candidate's either: not run.
_NOT_RUN_STATUSES = {"busy", "offline"}
_STORED_AS_IS = {"passed", "failed", "compile_error"}


# ---- specs and the public payload ------------------------------------------------------


def execution_spec(question: AssessmentQuestion) -> ExecutionSpec | None:
    """The question's execution spec, or None when it is graded by the AI."""
    rubric = question.scoring_rubric or {}
    config = rubric.get("execution") if isinstance(rubric, dict) else None
    if not isinstance(config, dict) or "kind" not in config:
        return None
    try:
        return parse_execution_spec(config)
    except SpecError as exc:
        logger.warning("question %s has an unusable execution spec: %s", getattr(question, "id", None), exc)
        return None


def public_execution_metadata(question: AssessmentQuestion) -> dict[str, Any]:
    spec = execution_spec(question)
    if spec is None:
        return {
            "execution_supported": False,
            "execution_reason": AI_GRADED_REASON,
            "execution_kind": None,
            "languages": [],
            "starter_by_language": {},
            "examples": [],
            "language": None,
            "function_name": None,
            "starter_code": None,
        }
    view = public_view(spec)
    first = view["languages"][0]
    return {
        "execution_supported": True,
        "execution_reason": None,
        "execution_kind": view["kind"],
        "languages": view["languages"],
        "starter_by_language": view["starter_by_language"],
        "examples": view["examples"],
        "language": first,
        "function_name": view["function_name"],
        "starter_code": view["starter_by_language"].get(first),
    }


def sanitized_scoring_rubric(question: AssessmentQuestion) -> dict:
    rubric = dict(question.scoring_rubric or {})
    rubric.pop("execution", None)
    rubric.pop("mcq", None)
    rubric.pop("objective", None)
    rubric.pop("follow_up_templates", None)
    rubric.pop("follow_up", None)
    return rubric


# ---- runner status -----------------------------------------------------------------------


def runner_enabled() -> bool:
    return get_settings().code_runner_backend == "docker"


def code_runner_health() -> str:
    """``"ready"`` when the Docker backend is on, Docker answers and every image is built."""
    if not runner_enabled():
        return "offline"
    try:
        runner = docker_runner.runner_status()
    except Exception:  # a probe that blows up means offline, never a failed health check
        logger.exception("code runner status check failed")
        return "offline"
    return "ready" if runner.get("status") == "ready" and not runner.get("missing_images") else "offline"


def _offline_response(tests: list[dict]) -> RunCodeResponse:
    return RunCodeResponse(
        status="offline", passed_count=0, failed_count=len(tests), total_count=len(tests), runtime_ms=0,
        test_results=[CodeTestResult(name=str(t.get("name", "")), passed=False, error=RUNNER_OFFLINE_MESSAGE) for t in tests],
        stdout="", stderr="", message=RUNNER_OFFLINE_MESSAGE,
    )


# ---- Run Code ------------------------------------------------------------------------------


def runnable_spec(question: AssessmentQuestion) -> ExecutionSpec:
    spec = execution_spec(question)
    if spec is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This question is graded by the AI against the rubric, not by running tests.",
        )
    return spec


def resolve_language(spec: ExecutionSpec, language: str | None) -> str:
    """``language``, or the question's first language; 422 if the question does not offer it."""
    chosen = language or spec.languages[0]
    if chosen not in spec.languages:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{chosen} is not offered for this question (offered: {', '.join(spec.languages)})",
        )
    return chosen


def run_examples(spec: ExecutionSpec, language: str, code: str) -> RunCodeResponse:
    """Run ``code`` against the spec's visible examples, never its hidden tests."""
    if not runner_enabled():
        return _offline_response(spec.examples)
    return executor.run_tests(spec, language, code, spec.examples)


# ---- Submit --------------------------------------------------------------------------------


def hidden_tests_record(response: RunCodeResponse | None, language: str, *, total: int) -> dict[str, Any]:
    """What a submit stores in ``answer_metadata["hidden_tests"]``: counts and per-test
    pass/fail by index only. Never names, values, errors or output (they can carry
    hidden inputs), so the record is safe to return to the candidate."""
    nothing_ran = response is not None and response.status == "error" and not response.runtime_ms
    if response is None or response.status in _NOT_RUN_STATUSES or nothing_ran:
        return {"status": "not_run", "passed": 0, "total": total, "language": language, "runtime_ms": 0, "tests": []}
    stored = response.status if response.status in _STORED_AS_IS else "failed"
    results = list(response.test_results)[:total]
    passed_flags = [bool(result.passed) for result in results] + [False] * (total - len(results))
    if stored == "compile_error":
        passed_flags = [False] * total
    passed = sum(passed_flags)
    if stored == "passed" and passed != total:
        stored = "failed"
    return {
        "status": stored,
        "passed": passed,
        "total": total,
        "language": language,
        "runtime_ms": int(response.runtime_ms or 0),
        "tests": [{"index": index, "passed": flag} for index, flag in enumerate(passed_flags)],
    }


def hidden_tests_prompt_summary(record: Any) -> dict[str, Any] | None:
    """The hidden-test result as the AI prompt sees it: status and counts only, never
    per-test flags (and the record never holds inputs, outputs or names anyway)."""
    if not isinstance(record, dict):
        return None
    return {"status": record.get("status"), "passed": record.get("passed"), "total": record.get("total")}


def no_code_record(spec: ExecutionSpec, language: str) -> dict[str, Any]:
    """No code submitted: every test fails, nothing is run."""
    total = len(spec.examples) + len(spec.hidden)
    return {
        "status": "failed", "passed": 0, "total": total, "language": language, "runtime_ms": 0,
        "tests": [{"index": index, "passed": False} for index in range(total)],
    }


def _normalised_code(code: str) -> str:
    """Code with line endings, trailing spaces and blank lines ignored (indentation kept)."""
    lines = code.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    return "\n".join(line.rstrip() for line in lines if line.strip())


def is_unchanged_starter(spec: ExecutionSpec, language: str, code: str) -> bool:
    """True when ``code`` is the question's starter for ``language``, as handed out."""
    starter = spec.starter.get(language)
    return bool(starter) and _normalised_code(code) == _normalised_code(starter)


def full_run_budget_s(language: str) -> float:
    """The longest one run can legitimately take: the queue wait for a slot, the
    container's own clock (compile + run for Java and C++), the kill grace, the
    docker exec allowance and the daemon probe that follows a backstop. A run cut off
    by this budget is the runner's fault, never the code's: the code's own timeouts
    end well inside it."""
    return (
        docker_runner.ACQUIRE_TIMEOUT_S
        + executor._time_limit(language)
        + docker_runner.KILL_GRACE_S
        + docker_runner.EXEC_OVERHEAD_S
        + docker_runner.PROBE_TIMEOUT_S
    )


def run_hidden_tests(spec: ExecutionSpec, language: str, code: str, *, budget_s: float | None = None) -> dict[str, Any]:
    """Run ``code`` against the examples and hidden tests within ``budget_s``
    (default ``SUBMIT_BUDGET_S``; the report-time retry passes ``full_run_budget_s``).

    The run happens on a daemon thread: past the budget the caller gets a
    ``not_run`` record at once and the run finishes (and frees its slot) on its own.

    The question's own starter, unchanged, counts as no code: every test fails and
    nothing runs (a starter that throws must never pass the tests expecting an error).
    """
    if is_unchanged_starter(spec, language, code):
        return no_code_record(spec, language)
    budget = SUBMIT_BUDGET_S if budget_s is None else budget_s
    tests = [*spec.examples, *spec.hidden]
    if not runner_enabled():
        return hidden_tests_record(None, language, total=len(tests))
    outcome: dict[str, RunCodeResponse] = {}

    def work() -> None:
        try:
            outcome["response"] = executor.run_tests(spec, language, code, tests)
        except Exception:  # the executor should never raise; a surprise is "not run", logged
            logger.exception("hidden test run failed unexpectedly")

    thread = threading.Thread(target=work, name="hirdup-hidden-tests", daemon=True)
    thread.start()
    thread.join(budget)
    if thread.is_alive():
        logger.warning("hidden tests did not finish within %ss; stored as not run", budget)
        return hidden_tests_record(None, language, total=len(tests))
    return hidden_tests_record(outcome.get("response"), language, total=len(tests))


# ---- startup -------------------------------------------------------------------------------


def warm_up_code_runner() -> None:
    """Start the SQL sandbox (if its image is built), drop runs a killed process left
    behind, and start idle containers for every built language. Logs failures, never raises."""
    try:
        languages = list(docker_runner.runner_status().get("languages") or [])
    except Exception:
        logger.exception("code runner warm-up: status check failed")
        return
    if "sql" in languages:
        try:
            sql_runner.ensure_sql_sandbox()
            sql_runner.sweep_orphan_runs()
        except Exception as exc:
            logger.warning("code runner warm-up: SQL sandbox not ready: %s", exc)
    try:
        docker_runner.warm_pool(languages)
    except Exception:
        logger.exception("code runner warm-up: could not warm the pool")


def start_code_runner_warm_up() -> threading.Thread | None:
    """Warm up on a background thread so a slow or stopped Docker never delays startup."""
    if not runner_enabled():
        return None
    thread = threading.Thread(target=warm_up_code_runner, name="hirdup-runner-warm-up", daemon=True)
    thread.start()
    return thread
