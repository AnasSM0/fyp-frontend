"""The code-runner adapter (app.services.code_execution_service) and the run/submit API.

Docker is never touched here: the sandbox executor is replaced by ``FakeExecutor``
and the backend is "off" unless a test switches it to "docker". Real runs live in
tests/test_code_runner_api.py (``-m docker``) and tests/test_sandbox_docker.py.
"""
from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.assessment import AssessmentAnswer, AssessmentQuestion, AssessmentSession, QuestionBank
from app.models.profile import CandidateProfile
from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services import code_execution_service
from app.services.code_execution_service import (
    execution_spec,
    hidden_tests_record,
    public_execution_metadata,
    run_hidden_tests,
    sanitized_scoring_rubric,
)
from app.services.sandbox.spec import parse_execution_spec

TWO_SUM_SPEC = {
    "kind": "function",
    "function_name": "solve",
    "signature": {
        "params": [{"name": "nums", "type": "list<int>"}, {"name": "target", "type": "int"}],
        "returns": "list<int>",
    },
    "languages": ["python", "javascript", "typescript", "java", "cpp"],
    "starter": {
        "python": "def solve(nums, target):\n    pass\n",
        "javascript": "function solve(nums, target) {\n}\n",
    },
    "examples": [
        {"name": "Basic case", "args": [[2, 7, 11, 15], 9], "expected": [0, 1]},
        {"name": "Middle pair", "args": [[3, 2, 4], 6], "expected": [1, 2]},
    ],
    "hidden": [
        {"name": "hidden duplicates", "args": [[3, 3], 6], "expected": [0, 1]},
        {"name": "hidden negatives", "args": [[-1, -2, -3], -5], "expected": [1, 2]},
    ],
    "reference": {
        "python": "def solve(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n"
        "        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n",
    },
}

TWO_SUM_CODE = (
    "def solve(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n"
    "            return [seen[target - n], i]\n        seen[n] = i\n    return []\n"
)

OLD_FORMAT_EXECUTION = {
    "execution_supported": True,
    "language": "python",
    "function_name": "solve",
    "starter_code": "def solve(nums, target):\n    pass",
    "test_cases": [{"name": "Basic case", "args": [[2, 7, 11, 15], 9], "expected": [0, 1]}],
}


# ---- shared helpers (also used by test_code_runner_api and test_recruiter_evidence) ----


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def signup(client: TestClient, email: str, role: str = "candidate") -> dict:
    response = client.post(
        "/auth/signup",
        json={"email": email, "password": "password123", "role": role},
    )
    assert response.status_code == 201
    return response.json()


def create_profile(client: TestClient, token: str, name: str) -> dict:
    response = client.put(
        "/profiles/candidate/me",
        json={
            "full_name": name,
            "university": "FAST NUCES",
            "degree": "BS Computer Science",
            "graduation_year": 2026,
            "gpa": 3.6,
            "gpa_scale": 4.0,
            "target_role": "Full Stack Developer",
            "experience_level": "Student",
            "tech_stack": ["Python", "FastAPI"],
            "skills": ["Python", "Testing"],
            "profile_complete": True,
        },
        headers=auth_header(token),
    )
    assert response.status_code == 200
    return response.json()


def create_session_with_questions(
    db: Session,
    candidate_id: str,
    executions: list[dict | None],
) -> tuple[AssessmentSession, list[AssessmentQuestion]]:
    """An in-progress session whose questions carry ``executions`` as
    ``scoring_rubric["execution"]`` (None: no execution config)."""
    session = AssessmentSession(
        candidate_id=candidate_id,
        status="in_progress",
        target_role="Full Stack Developer",
        experience_level="Student",
        selected_difficulty="intermediate",
        started_at=datetime.now(timezone.utc),
        current_order_index=0,
        total_questions=len(executions),
        session_plan_metadata={"test": "code_execution"},
    )
    db.add(session)
    db.flush()
    questions = []
    for index, execution in enumerate(executions):
        bank = QuestionBank(
            id=f"exec-bank-{uuid4()}",
            role="full_stack",
            category="coding",
            tech_stack=["Python"],
            difficulty="intermediate",
            question_type="coding",
            question_text=f"Coding question {index + 1}: implement the function described.",
            expected_concepts=["hash map", "single pass"],
            scoring_rubric={},
            time_limit_seconds=300,
            follow_up_templates=[],
        )
        db.add(bank)
        db.flush()
        rubric = {"must_have_concepts": ["hash map"]}
        if execution is not None:
            rubric["execution"] = execution
        question = AssessmentQuestion(
            session_id=session.id,
            question_bank_id=bank.id,
            order_index=index,
            question_text=bank.question_text,
            question_type="coding",
            category="coding",
            difficulty="intermediate",
            time_limit_seconds=300,
            expected_concepts=bank.expected_concepts,
            scoring_rubric=rubric,
        )
        db.add(question)
        questions.append(question)
    db.commit()
    db.refresh(session)
    for question in questions:
        db.refresh(question)
    return session, questions


def create_executable_session(
    db: Session, candidate_id: str, *, execution: dict | None = None
) -> tuple[AssessmentSession, AssessmentQuestion]:
    session, questions = create_session_with_questions(
        db, candidate_id, [execution if execution is not None else TWO_SUM_SPEC]
    )
    return session, questions[0]


def candidate_with_session(client: TestClient, db: Session, email: str, *, execution: dict | None = None):
    user = signup(client, email)
    profile_payload = create_profile(client, user["access_token"], email)
    profile = db.get(CandidateProfile, profile_payload["id"])
    assert profile is not None
    session, question = create_executable_session(db, profile.id, execution=execution)
    return user, session, question


class FakeExecutor:
    """Stands in for ``sandbox.executor.run_tests``. The first ``passing`` tests pass
    (default: all); every field of the response echoes the tests it was given, so a
    leak of hidden-test data shows up in whatever carries it. Records each call."""

    def __init__(
        self, status: str = "passed", *, passing: int | None = None, delay_s: float = 0.0, runtime_ms: int = 42
    ) -> None:
        self.status = status
        self.passing = passing
        self.delay_s = delay_s
        self.runtime_ms = runtime_ms
        self.calls: list[dict] = []

    def __call__(self, spec, language, code, tests):
        self.calls.append({"spec": spec, "language": language, "code": code, "tests": list(tests)})
        if self.delay_s:
            time.sleep(self.delay_s)
        passing = len(tests) if self.passing is None else self.passing
        if self.status in {"busy", "offline", "compile_error"}:
            passing = 0
        echo = json.dumps(tests)
        results = [
            CodeTestResult(
                name=str(t.get("name")),
                passed=index < passing,
                expected_output=json.dumps(t.get("expected", t.get("expected_rows"))),
                actual_output=json.dumps(t),
                error=f"error in {json.dumps(t)}",
            )
            for index, t in enumerate(tests)
        ]
        return RunCodeResponse(
            status=self.status,
            passed_count=passing,
            failed_count=len(tests) - passing,
            total_count=len(tests),
            runtime_ms=self.runtime_ms,
            test_results=results,
            stdout=f"stdout {echo}",
            stderr=f"stderr {echo}",
            message=f"message {echo}",
        )


@pytest.fixture()
def docker_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")


def use_executor(monkeypatch: pytest.MonkeyPatch, fake: FakeExecutor) -> FakeExecutor:
    monkeypatch.setattr("app.services.sandbox.executor.run_tests", fake)
    return fake


def run_code(client: TestClient, user: dict, session, question, code: str, language: str = "python", **extra):
    return client.post(
        f"/assessments/sessions/{session.id}/questions/{question.id}/run-code",
        json={"language": language, "code": code, **extra},
        headers=auth_header(user["access_token"]),
    )


def submit(client: TestClient, user: dict, session, question, code: str | None, **extra):
    payload = {
        "assessment_question_id": question.id,
        "answer_text": "Hash map lookup in a single pass.",
        "duration_seconds": 300,
        "metadata": {},
        **extra,
    }
    if code is not None:
        payload["code_text"] = code
    return client.post(
        f"/assessments/sessions/{session.id}/answers", json=payload, headers=auth_header(user["access_token"])
    )


# ---- spec loading and the public payload --------------------------------------------


def _question(execution) -> AssessmentQuestion:
    rubric = {"must_have_concepts": ["hash map"]}
    if execution is not None:
        rubric["execution"] = execution
    return AssessmentQuestion(scoring_rubric=rubric)


def test_execution_spec_parses_new_format_only() -> None:
    spec = execution_spec(_question(TWO_SUM_SPEC))
    assert spec is not None and spec.kind == "function" and spec.function_name == "solve"
    assert execution_spec(_question(OLD_FORMAT_EXECUTION)) is None
    assert execution_spec(_question({"kind": "function", "languages": ["ruby"]})) is None
    assert execution_spec(_question(None)) is None
    assert execution_spec(AssessmentQuestion(scoring_rubric=None)) is None


def test_public_metadata_for_runnable_question() -> None:
    metadata = public_execution_metadata(_question(TWO_SUM_SPEC))
    assert metadata["execution_supported"] is True
    assert metadata["execution_kind"] == "function"
    assert metadata["languages"] == TWO_SUM_SPEC["languages"]
    assert metadata["language"] == "python"
    assert metadata["function_name"] == "solve"
    assert metadata["starter_by_language"] == TWO_SUM_SPEC["starter"]
    assert metadata["starter_code"] == TWO_SUM_SPEC["starter"]["python"]
    assert metadata["examples"] == TWO_SUM_SPEC["examples"]
    serialized = json.dumps(metadata)
    assert "hidden" not in serialized and "seen = {}" not in serialized


@pytest.mark.parametrize("execution", [None, OLD_FORMAT_EXECUTION, {"kind": "react"}])
def test_public_metadata_for_ai_graded_question(execution) -> None:
    metadata = public_execution_metadata(_question(execution))
    assert metadata["execution_supported"] is False
    assert metadata["execution_kind"] is None
    assert metadata["languages"] == [] and metadata["examples"] == [] and metadata["starter_by_language"] == {}
    assert metadata["language"] is None and metadata["starter_code"] is None


def test_sanitized_rubric_strips_execution() -> None:
    rubric = sanitized_scoring_rubric(_question(TWO_SUM_SPEC))
    assert "execution" not in rubric and rubric["must_have_concepts"] == ["hash map"]


# ---- hidden-test records -------------------------------------------------------------


SPEC = parse_execution_spec(TWO_SUM_SPEC)
ALL_TESTS = SPEC.examples + SPEC.hidden


@pytest.mark.parametrize(
    ("status", "passing", "runtime_ms", "stored", "passed"),
    [
        ("passed", None, 42, "passed", 4),
        ("failed", 3, 42, "failed", 3),
        ("timeout", 1, 5000, "failed", 1),
        # the code ran and crashed (or its output was unreadable): the code's fault
        ("error", 0, 42, "failed", 0),
        # nothing ran (bad spec, SQL setup failed, surprise in the runner): never the candidate's fault
        ("error", 0, 0, "not_run", 0),
        ("compile_error", None, 900, "compile_error", 0),
        ("busy", None, 0, "not_run", 0),
        ("offline", None, 0, "not_run", 0),
    ],
)
def test_hidden_tests_record_maps_statuses(status, passing, runtime_ms, stored, passed) -> None:
    response = FakeExecutor(status, passing=passing, runtime_ms=runtime_ms)(SPEC, "python", "code", ALL_TESTS)
    record = hidden_tests_record(response, "python", total=len(ALL_TESTS))
    assert record["status"] == stored
    assert record["passed"] == passed
    assert record["total"] == 4
    assert record["language"] == "python"
    assert set(record) == {"status", "passed", "total", "language", "runtime_ms", "tests"}
    if stored == "not_run":
        assert record["tests"] == [] and record["runtime_ms"] == 0
    else:
        assert record["tests"] == [{"index": i, "passed": i < passed} for i in range(4)]


def test_run_hidden_tests_runs_examples_and_hidden(monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor("failed", passing=3))
    record = run_hidden_tests(SPEC, "javascript", "function solve() {}")
    assert [t["name"] for t in fake.calls[0]["tests"]] == [t["name"] for t in ALL_TESTS]
    assert fake.calls[0]["language"] == "javascript"
    assert record["status"] == "failed" and record["passed"] == 3 and record["total"] == 4
    assert "hidden" not in json.dumps(record)


def test_run_hidden_tests_over_budget_is_not_run(monkeypatch, docker_backend) -> None:
    monkeypatch.setattr(code_execution_service, "SUBMIT_BUDGET_S", 0.2)
    use_executor(monkeypatch, FakeExecutor("passed", delay_s=1.0))
    started = time.monotonic()
    record = run_hidden_tests(SPEC, "python", TWO_SUM_CODE)
    assert time.monotonic() - started < 0.9
    assert record["status"] == "not_run" and record["total"] == 4


def test_run_hidden_tests_executor_crash_is_not_run(monkeypatch, docker_backend) -> None:
    def explode(*_args):
        raise RuntimeError("surprise")

    monkeypatch.setattr("app.services.sandbox.executor.run_tests", explode)
    assert run_hidden_tests(SPEC, "python", TWO_SUM_CODE)["status"] == "not_run"


def test_run_hidden_tests_with_backend_off_never_calls_the_executor(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    fake = use_executor(monkeypatch, FakeExecutor())
    assert run_hidden_tests(SPEC, "python", TWO_SUM_CODE)["status"] == "not_run"
    assert fake.calls == []


def test_run_hidden_tests_runs_on_a_daemon_thread(monkeypatch, docker_backend) -> None:
    """A run stuck past the budget must not keep the API process from exiting."""
    threads: list[threading.Thread] = []

    def executor(spec, language, code, tests):
        threads.append(threading.current_thread())
        return FakeExecutor()(spec, language, code, tests)

    monkeypatch.setattr("app.services.sandbox.executor.run_tests", executor)
    run_hidden_tests(SPEC, "python", TWO_SUM_CODE)
    assert threads and threads[0] is not threading.main_thread() and threads[0].daemon


# ---- run-code endpoint -----------------------------------------------------------------


def test_run_code_runs_examples_only(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-pass@example.com")
    response = run_code(client, user, session, question, TWO_SUM_CODE)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "passed" and body["passed_count"] == body["total_count"] == 2
    assert fake.calls[0]["tests"] == TWO_SUM_SPEC["examples"]


def test_run_code_rejects_unknown_and_unoffered_languages(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-lang@example.com")
    assert run_code(client, user, session, question, "x", language="ruby").status_code == 422
    assert run_code(client, user, session, question, "SELECT 1", language="sql").status_code == 422
    assert fake.calls == []


def test_non_owner_cannot_run_code(client: TestClient, db_session: Session) -> None:
    owner, session, question = candidate_with_session(client, db_session, "runner-owner@example.com")
    other = signup(client, "runner-other@example.com")
    create_profile(client, other["access_token"], "Other Candidate")
    response = run_code(client, other, session, question, TWO_SUM_CODE)
    assert response.status_code in {403, 404}


@pytest.mark.parametrize("execution", [OLD_FORMAT_EXECUTION, {"execution_supported": False}])
def test_ai_graded_question_cannot_be_run(client: TestClient, db_session: Session, monkeypatch, docker_backend, execution) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(
        client, db_session, f"runner-ai-{uuid4().hex[:6]}@example.com", execution=execution
    )
    assert run_code(client, user, session, question, TWO_SUM_CODE).status_code == 409
    assert fake.calls == []


# ---- submit ----------------------------------------------------------------------------


def test_run_cache_is_keyed_by_language(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-cache@example.com")
    assert run_code(client, user, session, question, TWO_SUM_CODE, language="javascript").status_code == 200
    response = submit(client, user, session, question, TWO_SUM_CODE, language="python")
    assert response.status_code == 200
    answer = db_session.get(AssessmentAnswer, response.json()["answer"]["id"])
    assert "latest_run_result" not in answer.answer_metadata


def test_run_cache_matches_language_and_code(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-cache-hit@example.com")
    run_code(client, user, session, question, TWO_SUM_CODE, language="javascript")
    run_code(client, user, session, question, "def solve(nums, target):\n    return []\n", language="python")
    response = submit(client, user, session, question, TWO_SUM_CODE, language="javascript")
    answer = db_session.get(AssessmentAnswer, response.json()["answer"]["id"])
    assert answer.answer_metadata["run_result_source"] == "server"
    assert answer.answer_metadata["latest_run_result"]["language"] == "javascript"


def test_submit_defaults_to_the_first_language(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-default-lang@example.com")
    response = submit(client, user, session, question, TWO_SUM_CODE)
    assert response.status_code == 200
    assert fake.calls[0]["language"] == "python"
    assert response.json()["answer"]["metadata"]["hidden_tests"]["language"] == "python"


def test_submit_rejects_a_language_the_question_does_not_offer(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-bad-lang@example.com")
    assert submit(client, user, session, question, TWO_SUM_CODE, language="sql").status_code == 422
    assert submit(client, user, session, question, TWO_SUM_CODE, language="ruby").status_code == 422
    assert fake.calls == []


def test_client_cannot_forge_hidden_test_results(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    use_executor(monkeypatch, FakeExecutor("failed", passing=0))
    user, session, question = candidate_with_session(client, db_session, "runner-forge@example.com")
    forged = {"status": "passed", "passed": 99, "total": 99, "language": "python", "runtime_ms": 1, "tests": []}
    response = submit(client, user, session, question, TWO_SUM_CODE, metadata={"hidden_tests": forged})
    hidden = response.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden["status"] == "failed" and hidden["passed"] == 0 and hidden["total"] == 4


def test_client_cannot_forge_hidden_tests_on_ai_graded_questions(client: TestClient, db_session: Session) -> None:
    user, session, question = candidate_with_session(
        client, db_session, "runner-forge-ai@example.com", execution=OLD_FORMAT_EXECUTION
    )
    forged = {"status": "passed", "passed": 9, "total": 9}
    response = submit(client, user, session, question, TWO_SUM_CODE, metadata={"hidden_tests": forged})
    assert "hidden_tests" not in response.json()["answer"]["metadata"]


def test_submit_without_code_fails_the_tests_without_running(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(client, db_session, "runner-no-code@example.com")
    response = submit(client, user, session, question, None)
    assert response.status_code == 200
    hidden = response.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden["status"] == "failed" and hidden["passed"] == 0 and hidden["total"] == 4
    assert fake.calls == []


def test_ai_graded_question_submit_runs_nothing(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, question = candidate_with_session(
        client, db_session, "runner-ai-submit@example.com", execution=OLD_FORMAT_EXECUTION
    )
    response = submit(client, user, session, question, TWO_SUM_CODE, language="python")
    assert response.status_code == 200
    assert "hidden_tests" not in response.json()["answer"]["metadata"]
    assert fake.calls == []


def test_submit_does_not_wait_on_the_runner_inside_a_transaction(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    """The answer is committed before the hidden tests run."""
    seen: list[bool] = []
    fake = FakeExecutor()

    def executor(spec, language, code, tests):
        seen.append(db_session.in_transaction())
        return fake(spec, language, code, tests)

    monkeypatch.setattr("app.services.sandbox.executor.run_tests", executor)
    user, session, question = candidate_with_session(client, db_session, "runner-tx@example.com")
    assert submit(client, user, session, question, TWO_SUM_CODE).status_code == 200
    assert seen == [False]


def test_runner_side_error_before_any_run_is_not_run(docker_backend) -> None:
    """The real executor reports a question/runner fault as error with runtime 0
    (here: a language the spec lacks); that must never cost the candidate their tests."""
    assert run_hidden_tests(SPEC, "sql", "SELECT 1")["status"] == "not_run"
