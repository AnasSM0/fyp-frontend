"""The Docker code runner wired into the API: run-code, submit, health, reports, startup.

The executor is faked (``tests.test_code_execution.FakeExecutor``) except in tests
marked ``docker``, which run for real:

    pytest -m docker tests/test_code_runner_api.py -v
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings, validate_runtime_settings
from app.models.assessment import AssessmentAnswer
from app.models.profile import CandidateProfile
from app.services import code_execution_service
from app.services.sandbox import docker_runner, sql_runner
from app.services.sandbox.docker_runner import RunnerOffline
from tests.test_code_execution import (
    FakeExecutor,
    auth_header,
    create_profile,
    create_session_with_questions,
    run_code,
    signup,
    submit,
    use_executor,
)

# ---- a fixture spec full of sentinels that must never reach a browser --------------------

HIDDEN_NAMES = ["hidden_secret_alpha", "hidden_secret_beta"]
HIDDEN_ARGS = [[[70001, 70002], 13], [[80001], 17]]
HIDDEN_EXPECTED = [[910013, 910026], [1360017]]
PY_REFERENCE = "def scale(values, factor):  # REFERENCE_SENTINEL_PY\n    return [v * factor for v in values]\n"
JS_REFERENCE = "function scale(values, factor) { /* REFERENCE_SENTINEL_JS */ return values.map(v => v * factor); }\n"

SCALE_SPEC = {
    "kind": "function",
    "function_name": "scale",
    "signature": {
        "params": [{"name": "values", "type": "list<int>"}, {"name": "factor", "type": "int"}],
        "returns": "list<int>",
    },
    "languages": ["python", "javascript", "typescript", "java", "cpp"],
    "starter": {
        "python": "def scale(values, factor):\n    pass\n",
        "javascript": "function scale(values, factor) {\n}\n",
    },
    "examples": [
        {"name": "Small list", "args": [[1, 2], 3], "expected": [3, 6]},
        {"name": "Empty list", "args": [[], 5], "expected": []},
    ],
    "hidden": [
        {"name": name, "args": args, "expected": expected}
        for name, args, expected in zip(HIDDEN_NAMES, HIDDEN_ARGS, HIDDEN_EXPECTED)
    ],
    "reference": {"python": PY_REFERENCE, "javascript": JS_REFERENCE},
}
SCALE_CODE = "def scale(values, factor):\n    return [v * factor for v in values]\n"

SCHEMA_SQL = "CREATE TABLE secret_vault_tbl (id int, label text); INSERT INTO secret_vault_tbl VALUES (1, 'schema_seed_sentinel');"
SQL_HIDDEN_SEED = "INSERT INTO secret_vault_tbl VALUES (777123, 'hidden_seed_sentinel');"
SQL_REFERENCE = "SELECT id FROM secret_vault_tbl ORDER BY id -- SQL_REFERENCE_SENTINEL"
SQL_SPEC = {
    "kind": "sql",
    "languages": ["sql"],
    "starter": {"sql": "SELECT\n"},
    "schema_sql": SCHEMA_SQL,
    "examples": [{"name": "Seeded rows", "expected_rows": [[1]], "order_matters": True}],
    "hidden": [
        {"name": "hidden_sql_secret", "expected_rows": [[1], [777123]], "order_matters": True, "seed_sql": SQL_HIDDEN_SEED}
    ],
    "reference": {"sql": SQL_REFERENCE},
}
SQL_CODE = "SELECT id FROM secret_vault_tbl ORDER BY id"

SENTINELS = [
    *HIDDEN_NAMES,
    "hidden_sql_secret",
    *(json.dumps(value) for value in HIDDEN_EXPECTED),
    *(json.dumps(args) for args in HIDDEN_ARGS),
    "70001",
    "80001",
    "910013",
    "1360017",
    "777123",
    "REFERENCE_SENTINEL_PY",
    "REFERENCE_SENTINEL_JS",
    "SQL_REFERENCE_SENTINEL",
    "secret_vault_tbl (id int",
    "schema_seed_sentinel",
    "hidden_seed_sentinel",
]


def assert_no_hidden_data(payload, where: str) -> None:
    text = payload if isinstance(payload, str) else json.dumps(payload)
    leaked = [sentinel for sentinel in SENTINELS if sentinel in text]
    assert not leaked, f"{where} leaks {leaked}"


def candidate(client: TestClient, db: Session, email: str, specs: list[dict]):
    user = signup(client, email)
    profile_payload = create_profile(client, user["access_token"], email)
    profile = db.get(CandidateProfile, profile_payload["id"])
    session, questions = create_session_with_questions(db, profile.id, specs)
    return user, session, questions


@pytest.fixture()
def docker_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")


def _use_stub_evaluation(monkeypatch, *, batch: bool) -> None:
    from app.services.gemini_provider import FallbackAIProvider
    from tests.test_evaluations import eval_settings

    monkeypatch.setattr(
        "app.services.evaluation_service.get_settings", lambda: eval_settings(batch_evaluation_enabled=batch)
    )
    monkeypatch.setattr("app.services.evaluation_service.build_ai_provider", lambda _: FallbackAIProvider(None))


def _finish_and_generate(client: TestClient, user: dict, session) -> dict:
    headers = auth_header(user["access_token"])
    assert client.post(f"/assessments/sessions/{session.id}/finish", json={}, headers=headers).status_code == 200
    response = client.post(f"/evaluations/sessions/{session.id}/generate", json={}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


# ---- hidden data never reaches the browser (Review Focus 3) ---------------------------


def test_question_payload_has_no_hidden_or_reference(
    client: TestClient, db_session: Session, monkeypatch, docker_backend
) -> None:
    fake = use_executor(monkeypatch, FakeExecutor("failed", passing=3))
    user, session, (function_q, sql_q) = candidate(client, db_session, "leak-question@example.com", [SCALE_SPEC, SQL_SPEC])
    headers = auth_header(user["access_token"])

    detail = client.get(f"/assessments/sessions/{session.id}", headers=headers)
    assert detail.status_code == 200
    assert_no_hidden_data(detail.text, "session detail")
    current = detail.json()["current_question"]
    assert current["execution_kind"] == "function"
    assert current["languages"] == SCALE_SPEC["languages"]
    assert current["starter_by_language"] == SCALE_SPEC["starter"]
    assert current["examples"] == SCALE_SPEC["examples"]
    assert current["language"] == "python" and current["starter_code"] == SCALE_SPEC["starter"]["python"]
    assert "execution" not in current["scoring_rubric"]
    assert_no_hidden_data(client.get(f"/assessments/sessions/{session.id}/current-question", headers=headers).text, "current question")
    assert_no_hidden_data(client.get("/assessments/sessions/me/latest", headers=headers).text, "latest session")

    # Run Code: only the examples, whatever the request asks for.
    ran = run_code(
        client, user, session, function_q, SCALE_CODE,
        tests=SCALE_SPEC["hidden"], include_hidden=True, hidden=True,
    )
    assert ran.status_code == 200
    assert fake.calls[-1]["tests"] == SCALE_SPEC["examples"]
    assert_no_hidden_data(ran.text, "run-code response")

    submitted = submit(client, user, session, function_q, SCALE_CODE, language="python")
    assert submitted.status_code == 200
    assert [t["name"] for t in fake.calls[-1]["tests"]] == ["Small list", "Empty list", *HIDDEN_NAMES]
    assert_no_hidden_data(submitted.text, "submit response")
    hidden = submitted.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden == {
        "status": "failed", "passed": 3, "total": 4, "language": "python", "runtime_ms": 42,
        "tests": [{"index": 0, "passed": True}, {"index": 1, "passed": True}, {"index": 2, "passed": True}, {"index": 3, "passed": False}],
    }
    assert submitted.json()["next_question"]["execution_kind"] == "sql"

    # The SQL question: schema, seeds and reference stay on the server too.
    assert_no_hidden_data(client.get(f"/assessments/sessions/{session.id}/current-question", headers=headers).text, "sql question")
    ran_sql = run_code(client, user, session, sql_q, SQL_CODE, language="sql")
    assert ran_sql.status_code == 200
    assert fake.calls[-1]["tests"] == SQL_SPEC["examples"]
    assert_no_hidden_data(ran_sql.text, "sql run-code response")
    submitted_sql = submit(client, user, session, sql_q, SQL_CODE, language="sql")
    assert submitted_sql.status_code == 200
    assert_no_hidden_data(submitted_sql.text, "sql submit response")

    assert_no_hidden_data(client.get(f"/assessments/sessions/{session.id}", headers=headers).text, "session detail after submit")


@pytest.mark.parametrize("batch", [True, False])
def test_report_payload_has_no_hidden_inputs(
    client: TestClient, db_session: Session, monkeypatch, docker_backend, batch: bool
) -> None:
    _use_stub_evaluation(monkeypatch, batch=batch)
    use_executor(monkeypatch, FakeExecutor("failed", passing=1))
    captured: list[dict] = []
    from app.services import evaluation_service

    build_payload = evaluation_service.build_batch_evaluation_payload

    def capture(*args, **kwargs):
        captured.append(build_payload(*args, **kwargs))
        return captured[-1]

    monkeypatch.setattr(evaluation_service, "build_batch_evaluation_payload", capture)
    user, session, (function_q, sql_q) = candidate(
        client, db_session, f"leak-report-{batch}@example.com", [SCALE_SPEC, SQL_SPEC]
    )
    run_code(client, user, session, function_q, SCALE_CODE)
    assert submit(client, user, session, function_q, SCALE_CODE).status_code == 200
    assert submit(client, user, session, sql_q, SQL_CODE, language="sql").status_code == 200

    report = _finish_and_generate(client, user, session)
    assert_no_hidden_data(report, "generated report")
    headers = auth_header(user["access_token"])
    for path in (
        f"/evaluations/reports/session/{session.id}",
        f"/evaluations/reports/{report['id']}",
        "/evaluations/reports/me/latest",
        f"/evaluations/reports/session/{session.id}/debug",
    ):
        response = client.get(path, headers=headers)
        assert response.status_code == 200, path
        assert_no_hidden_data(response.text, path)
    if batch:
        assert captured
        assert_no_hidden_data(captured, "AI batch payload")
    code_tests = report["report_json"]["question_wise_scores"][0]["code_tests"]
    assert code_tests["status"] == "failed" and code_tests["passed"] == 1 and code_tests["total"] == 4


# ---- run-code -------------------------------------------------------------------------


@pytest.mark.parametrize("language", ["python", "javascript", "typescript", "java", "cpp", "sql"])
def test_run_code_accepts_each_language(
    client: TestClient, db_session: Session, monkeypatch, docker_backend, language: str
) -> None:
    fake = use_executor(monkeypatch, FakeExecutor())
    spec = SQL_SPEC if language == "sql" else SCALE_SPEC
    user, session, (question,) = candidate(client, db_session, f"run-{language}@example.com", [spec])
    response = run_code(client, user, session, question, "code", language=language)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "passed"
    assert fake.calls[0]["language"] == language
    assert fake.calls[0]["tests"] == spec["examples"]
    runs = db_session.get(type(session), session.id).session_plan_metadata["server_run_results"][question.id]
    assert [entry["language"] for entry in runs.values()] == [language]


def test_run_code_reports_offline_when_docker_down(
    client: TestClient, db_session: Session, monkeypatch, docker_backend
) -> None:
    def docker_down(*_args, **_kwargs):
        raise RunnerOffline("the docker command is not installed")

    monkeypatch.setattr(docker_runner, "run_container", docker_down)
    user, session, (question,) = candidate(client, db_session, "run-offline@example.com", [SCALE_SPEC])
    response = run_code(client, user, session, question, SCALE_CODE)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "offline" and body["passed_count"] == 0 and body["total_count"] == 2
    assert "offline" in body["message"].lower()


def test_run_code_reports_offline_when_backend_off(client: TestClient, db_session: Session, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, (question,) = candidate(client, db_session, "run-off@example.com", [SCALE_SPEC])
    response = run_code(client, user, session, question, SCALE_CODE)
    assert response.status_code == 200
    assert response.json()["status"] == "offline" and response.json()["total_count"] == 2
    assert fake.calls == []


# ---- health (Review Focus 1) ------------------------------------------------------------

READY_STATUS = {"status": "ready", "languages": ["python", "javascript", "typescript", "java", "cpp", "sql"], "missing_images": []}


def test_health_reports_runner_offline(client: TestClient, monkeypatch, docker_backend) -> None:
    monkeypatch.setattr(docker_runner, "_status_cache", None)

    def docker_down(*_args, **_kwargs):
        raise RunnerOffline("the docker command is not installed")

    monkeypatch.setattr(docker_runner, "_docker", docker_down)
    body = client.get("/health").json()
    assert body == {"status": "ok", "database": "ok", "code_runner": "offline"}


@pytest.mark.parametrize(
    ("backend", "runner", "expected"),
    [
        ("docker", READY_STATUS, "ready"),
        ("docker", {**READY_STATUS, "languages": ["python"], "missing_images": ["hirdup-runner-java:1"]}, "offline"),
        ("docker", {"status": "offline", "languages": [], "missing_images": []}, "offline"),
        ("off", READY_STATUS, "offline"),
    ],
)
def test_health_code_runner_status(client: TestClient, monkeypatch, backend, runner, expected) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", backend)
    monkeypatch.setattr(docker_runner, "runner_status", lambda: runner)
    assert client.get("/health").json()["code_runner"] == expected


# ---- submit and report retry (Review Focus 1) -------------------------------------------


def test_submit_succeeds_with_tests_not_run_when_runner_offline(
    client: TestClient, db_session: Session, monkeypatch, docker_backend
) -> None:
    def docker_down(*_args, **_kwargs):
        raise RunnerOffline("Docker Desktop is not running")

    monkeypatch.setattr(docker_runner, "run_container", docker_down)
    user, session, (question,) = candidate(client, db_session, "submit-offline@example.com", [SCALE_SPEC])
    response = submit(client, user, session, question, SCALE_CODE, language="python")
    assert response.status_code == 200
    hidden = response.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden == {"status": "not_run", "passed": 0, "total": 4, "language": "python", "runtime_ms": 0, "tests": []}
    assert response.json()["progress"]["answered"] == 1


def test_submit_with_backend_off_stores_not_run(client: TestClient, db_session: Session, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    fake = use_executor(monkeypatch, FakeExecutor())
    user, session, (question,) = candidate(client, db_session, "submit-off@example.com", [SCALE_SPEC])
    response = submit(client, user, session, question, SCALE_CODE, language="javascript")
    assert response.status_code == 200
    assert response.json()["answer"]["metadata"]["hidden_tests"]["status"] == "not_run"
    assert response.json()["answer"]["metadata"]["hidden_tests"]["language"] == "javascript"
    assert fake.calls == []


def test_report_retries_not_run_then_scores_ai_only(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    user, session, (question,) = candidate(client, db_session, "report-retry-off@example.com", [SCALE_SPEC])
    assert submit(client, user, session, question, SCALE_CODE, language="javascript").status_code == 200

    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    fake = use_executor(monkeypatch, FakeExecutor("busy"))
    report = _finish_and_generate(client, user, session)

    assert len(fake.calls) == 1
    assert fake.calls[0]["language"] == "javascript" and fake.calls[0]["code"] == SCALE_CODE.strip()
    assert [t["name"] for t in fake.calls[0]["tests"]] == ["Small list", "Empty list", *HIDDEN_NAMES]
    row = report["report_json"]["question_wise_scores"][0]
    assert row["code_tests"]["status"] == "not_run"
    assert row["code_tests"]["ai_only"] is True
    assert row["code_tests"]["note"] == "Tests could not be run"
    answer = db_session.get(AssessmentAnswer, row["answer_id"])
    assert answer.answer_metadata["hidden_tests"]["status"] == "not_run"


def test_report_retry_stores_tests_that_now_run(client: TestClient, db_session: Session, monkeypatch) -> None:
    _use_stub_evaluation(monkeypatch, batch=False)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    user, session, (question,) = candidate(client, db_session, "report-retry-ok@example.com", [SCALE_SPEC])
    assert submit(client, user, session, question, SCALE_CODE).status_code == 200

    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    fake = use_executor(monkeypatch, FakeExecutor("passed"))
    report = _finish_and_generate(client, user, session)

    assert len(fake.calls) == 1
    row = report["report_json"]["question_wise_scores"][0]
    assert row["code_tests"]["status"] == "passed" and row["code_tests"]["passed"] == 4
    assert row["code_tests"]["ai_only"] is False and "note" not in row["code_tests"]
    answer = db_session.get(AssessmentAnswer, row["answer_id"])
    assert answer.answer_metadata["hidden_tests"]["status"] == "passed"


def test_report_does_not_rerun_tests_that_ran(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    _use_stub_evaluation(monkeypatch, batch=True)
    fake = use_executor(monkeypatch, FakeExecutor("failed", passing=2))
    user, session, (question,) = candidate(client, db_session, "report-no-rerun@example.com", [SCALE_SPEC])
    assert submit(client, user, session, question, SCALE_CODE).status_code == 200
    report = _finish_and_generate(client, user, session)
    assert len(fake.calls) == 1
    assert report["report_json"]["question_wise_scores"][0]["code_tests"]["passed"] == 2


# ---- settings -----------------------------------------------------------------------------


def test_production_allows_docker_runner(monkeypatch) -> None:
    settings = Settings(
        _env_file=None, app_env="production", jwt_secret_key="x" * 48, enable_demo_login=False, code_runner_backend="docker"
    )
    validate_runtime_settings(settings)
    assert settings.code_runner_backend == "docker"


def test_code_runner_backend_defaults_to_docker_and_refuses_unknown(monkeypatch) -> None:
    monkeypatch.delenv("CODE_RUNNER_BACKEND", raising=False)
    assert Settings(_env_file=None).code_runner_backend == "docker"
    assert Settings(_env_file=None, code_runner_backend="off").code_runner_backend == "off"
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_env="production", jwt_secret_key="x" * 48, code_runner_backend="subprocess")


# ---- startup (warm-up, sql sandbox, orphan sweep) -----------------------------------------


def test_startup_warm_up_prepares_sql_sweeps_and_warms(monkeypatch) -> None:
    calls: list[tuple] = []
    monkeypatch.setattr(docker_runner, "runner_status", lambda: READY_STATUS)
    monkeypatch.setattr(sql_runner, "ensure_sql_sandbox", lambda: calls.append(("ensure",)))
    monkeypatch.setattr(sql_runner, "sweep_orphan_runs", lambda: calls.append(("sweep",)))
    monkeypatch.setattr(docker_runner, "warm_pool", lambda languages: calls.append(("warm", tuple(languages))))
    code_execution_service.warm_up_code_runner()
    assert calls == [("ensure",), ("sweep",), ("warm", tuple(READY_STATUS["languages"]))]


def test_startup_warm_up_skips_sql_without_its_image(monkeypatch) -> None:
    calls: list[tuple] = []
    monkeypatch.setattr(docker_runner, "runner_status", lambda: {**READY_STATUS, "languages": ["python"]})
    monkeypatch.setattr(sql_runner, "ensure_sql_sandbox", lambda: calls.append(("ensure",)))
    monkeypatch.setattr(sql_runner, "sweep_orphan_runs", lambda: calls.append(("sweep",)))
    monkeypatch.setattr(docker_runner, "warm_pool", lambda languages: calls.append(("warm", tuple(languages))))
    code_execution_service.warm_up_code_runner()
    assert calls == [("warm", ("python",))]


def test_startup_warm_up_swallows_failures(monkeypatch, caplog) -> None:
    warmed: list[list[str]] = []
    monkeypatch.setattr(docker_runner, "runner_status", lambda: READY_STATUS)

    def sql_down():
        raise RunnerOffline("could not start hirdup-runner-sql:1")

    monkeypatch.setattr(sql_runner, "ensure_sql_sandbox", sql_down)
    monkeypatch.setattr(sql_runner, "sweep_orphan_runs", lambda: pytest.fail("no sweep without a sandbox"))
    monkeypatch.setattr(docker_runner, "warm_pool", lambda languages: warmed.append(list(languages)))
    code_execution_service.warm_up_code_runner()
    assert warmed == [READY_STATUS["languages"]]
    assert "could not start hirdup-runner-sql:1" in caplog.text

    def status_down():
        raise RuntimeError("docker hung")

    monkeypatch.setattr(docker_runner, "runner_status", status_down)
    code_execution_service.warm_up_code_runner()  # logs, never raises


def test_startup_warm_up_runs_in_a_daemon_thread_only_for_docker(monkeypatch) -> None:
    ran: list[bool] = []
    monkeypatch.setattr(code_execution_service, "warm_up_code_runner", lambda: ran.append(True))
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    assert code_execution_service.start_code_runner_warm_up() is None
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    thread = code_execution_service.start_code_runner_warm_up()
    assert thread is not None and thread.daemon
    thread.join(5)
    assert ran == [True]


def test_sweep_drops_only_run_databases_and_roles(monkeypatch) -> None:
    scripts: list[str] = []
    a, b = "run_" + "a" * 32, "run_" + "b" * 32
    listing = f"d {a}\nd {a}_1\nd run_x; DROP DATABASE postgres\nd postgres\nr {b}\nr {a}\nr {a}_1\n"

    class Done:
        def __init__(self, stdout: str = "") -> None:
            self.returncode = 0
            self.stdout = stdout.encode()
            self.stderr = b""

    def admin(script: str, *, stop_on_error: bool = True):
        scripts.append(script)
        return Done(listing if len(scripts) == 1 else "")

    monkeypatch.setattr(sql_runner, "_admin_psql", admin)
    dropped = sql_runner.sweep_orphan_runs()
    assert dropped == 4
    assert "LIKE 'run\\_%'" in scripts[0]
    drop = scripts[1]
    assert drop.splitlines() == [
        f"DROP DATABASE IF EXISTS {a} WITH (FORCE);",
        f"DROP DATABASE IF EXISTS {a}_1 WITH (FORCE);",
        f"DROP ROLE IF EXISTS {b};",
        f"DROP ROLE IF EXISTS {a};",
    ]
    # Both run slots are free again afterwards.
    assert docker_runner.RUN_SEMAPHORE.acquire(timeout=0) and docker_runner.RUN_SEMAPHORE.acquire(timeout=0)
    docker_runner.RUN_SEMAPHORE.release()
    docker_runner.RUN_SEMAPHORE.release()


# ---- a real run (needs Docker and the images) -----------------------------------------------


@pytest.mark.docker
def test_submit_records_hidden_results(client: TestClient, db_session: Session, monkeypatch, docker_backend) -> None:
    # As in the running app (startup warm-up): a cold container start alone can eat
    # most of the submit's 15 s budget on Docker Desktop.
    docker_runner.warm_pool(["python", "javascript"], wait=True)
    user, session, (question, second) = candidate(client, db_session, "submit-real@example.com", [SCALE_SPEC, SCALE_SPEC])
    response = submit(client, user, session, question, SCALE_CODE, language="python")
    assert response.status_code == 200
    hidden = response.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden["status"] == "passed", hidden
    assert hidden["passed"] == hidden["total"] == 4 and hidden["language"] == "python"
    assert hidden["tests"] == [{"index": i, "passed": True} for i in range(4)]
    assert_no_hidden_data(response.text, "real submit response")

    wrong = "function scale(values, factor) {\n  return values;\n}\n"
    response = submit(client, user, session, second, wrong, language="javascript")
    hidden = response.json()["answer"]["metadata"]["hidden_tests"]
    assert hidden["status"] == "failed" and hidden["passed"] == 1 and hidden["total"] == 4, hidden


def test_ai_prompt_never_carries_hidden_tests(monkeypatch) -> None:
    """The per-answer AI prompt (non-batch reports) gets the rubric without its execution spec."""
    from tests.test_openrouter_provider import FakeResponse, fake_answer, fake_profile, provider

    sent: list[str] = []

    def fake_urlopen(request, timeout):
        sent.append(request.data.decode("utf-8"))
        return FakeResponse()

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    answer = fake_answer(code_text=SCALE_CODE, question_type="coding", category="coding")
    answer.assessment_question.scoring_rubric = {"technical_accuracy": 40, "execution": SCALE_SPEC}
    provider().evaluate_answer(fake_profile(), answer)
    assert sent and "technical_accuracy" in sent[0]
    assert_no_hidden_data(sent[0], "AI answer prompt")


# ---- report retry: full run budget, outside the db transaction (fix round 1) ---------------


def test_full_run_budget_covers_queue_wait_compile_run_and_overhead() -> None:
    from app.services.sandbox import executor

    for language in ("python", "javascript", "typescript", "java", "cpp", "sql"):
        expected = (
            docker_runner.ACQUIRE_TIMEOUT_S
            + executor._time_limit(language)
            + docker_runner.KILL_GRACE_S
            + docker_runner.EXEC_OVERHEAD_S
            + docker_runner.PROBE_TIMEOUT_S
        )
        assert code_execution_service.full_run_budget_s(language) == expected
    # C++/Java: 20 s queue + 16 s container clock + 1 + 5 + 5 s daemon probe: well past the submit's 15 s.
    assert code_execution_service.full_run_budget_s("cpp") > code_execution_service.SUBMIT_BUDGET_S


def test_report_retry_uses_full_budget_and_judges_a_timeout_as_failed(
    client: TestClient, db_session: Session, monkeypatch, docker_backend
) -> None:
    """Code slow enough to blow the submit budget (but within one run's own limits)
    is judged at report time: a timeout is failed, never AI-only."""
    from app.services.sandbox import executor

    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(code_execution_service, "SUBMIT_BUDGET_S", 0.2)
    # Shrink one run's real limits so the full budget is ~1.5 s instead of ~42 s.
    monkeypatch.setattr(docker_runner, "ACQUIRE_TIMEOUT_S", 0.0)
    monkeypatch.setattr(docker_runner, "KILL_GRACE_S", 0)
    monkeypatch.setattr(docker_runner, "EXEC_OVERHEAD_S", 0)
    monkeypatch.setattr(executor, "COMPILE_TIMEOUT_S", 0.2)
    monkeypatch.setattr(executor, "RUN_TIMEOUT_S", 0.3)
    fake = use_executor(monkeypatch, FakeExecutor("timeout", passing=1, delay_s=0.6, runtime_ms=600))
    user, session, (question,) = candidate(client, db_session, "report-retry-budget@example.com", [SCALE_SPEC])

    submitted = submit(client, user, session, question, "int scale() { for (;;); }", language="cpp")
    assert submitted.json()["answer"]["metadata"]["hidden_tests"]["status"] == "not_run"

    report = _finish_and_generate(client, user, session)
    assert len(fake.calls) == 2
    row = report["report_json"]["question_wise_scores"][0]["code_tests"]
    assert row["status"] == "failed" and row["passed"] == 1 and row["ai_only"] is False
    answer = db_session.get(AssessmentAnswer, report["report_json"]["question_wise_scores"][0]["answer_id"])
    assert answer.answer_metadata["hidden_tests"]["status"] == "failed"


def test_report_retry_does_not_wait_on_the_runner_inside_a_transaction(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    _use_stub_evaluation(monkeypatch, batch=True)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "off")
    user, session, (question,) = candidate(client, db_session, "report-retry-tx@example.com", [SCALE_SPEC])
    assert submit(client, user, session, question, SCALE_CODE).status_code == 200

    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    seen: list[bool] = []
    fake = FakeExecutor("passed")

    def executor(spec, language, code, tests):
        seen.append(db_session.in_transaction())
        return fake(spec, language, code, tests)

    monkeypatch.setattr("app.services.sandbox.executor.run_tests", executor)
    report = _finish_and_generate(client, user, session)
    assert seen == [False]
    assert report["report_json"]["question_wise_scores"][0]["code_tests"]["status"] == "passed"


def test_health_probes_the_runner_before_touching_the_database(client: TestClient, monkeypatch) -> None:
    """The runner probe can take up to 15 s: no database connection is held meanwhile."""
    from app.api.routes import health as health_route
    from app.db.session import get_db
    from app.main import app

    events: list[str] = []

    class SpySession:
        def execute(self, *_args, **_kwargs):
            events.append("db")

    def spy_db():
        yield SpySession()

    monkeypatch.setattr(health_route, "code_runner_health", lambda: events.append("runner") or "ready")
    previous = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = spy_db
    try:
        body = client.get("/health").json()
    finally:
        app.dependency_overrides[get_db] = previous
    assert body == {"status": "ok", "database": "ok", "code_runner": "ready"}
    assert events == ["runner", "db"]
