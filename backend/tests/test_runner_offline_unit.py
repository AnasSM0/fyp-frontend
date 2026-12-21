"""Docker going away after the pool warmed up (no Docker daemon needed).

The pool still holds idle container ids from before Docker stopped or froze, so a
run gets one and ``docker exec`` fails (stopped: "error during connect", exit 1,
no stdout) or hangs until the host backstop (frozen). Neither is the candidate's
doing: a short daemon probe must turn it into ``offline`` (Run) and ``not_run``
(Submit, retried at report time). While Docker answers the probe, the run keeps
its verdict: candidate code can print anything to stderr and can hold fd 1 open.
"""
from __future__ import annotations

import subprocess
import sys
import time

import pytest

from app.core.config import get_settings
from app.services import code_execution_service
from app.services.sandbox import docker_runner, executor
from app.services.sandbox.docker_runner import RunnerOffline
from app.services.sandbox.spec import parse_execution_spec
from tests.test_code_execution import TWO_SUM_CODE, TWO_SUM_SPEC

SPEC = parse_execution_spec(TWO_SUM_SPEC)
IMAGE = docker_runner.IMAGES["python"]
STOPPED_STDERR = (
    "error during connect: Post \"http://%2F%2F.%2Fpipe%2Fdocker_engine/v1.47/containers/x/exec\": "
    "open //./pipe/docker_engine: The system cannot find the file specified."
)


class Daemon:
    """Stands in for every short docker CLI call (``rm -f``, ``version``)."""

    def __init__(self, state: str) -> None:
        self.state = state  # "alive" | "stopped" | "frozen"
        self.calls: list[list[str]] = []

    def docker(self, args, *, timeout):
        self.calls.append(list(args))
        if args[:2] == ["rm", "-f"]:
            return subprocess.CompletedProcess(args, 0, b"", b"")
        if args[0] == "version":
            if self.state == "frozen":
                raise RunnerOffline(f"docker version did not answer within {timeout:g} s")
            if self.state == "stopped":
                return subprocess.CompletedProcess(args, 1, b"", STOPPED_STDERR.encode())
            return subprocess.CompletedProcess(args, 0, b"27.3.1\n", b"")
        raise AssertionError(f"unexpected docker call {args}")

    def probes(self) -> int:
        return sum(1 for call in self.calls if call[0] == "version")


def _cli(script: str):
    """A fake ``docker exec``: a real child process running ``script``."""
    real_popen = subprocess.Popen

    def popen(args, **kwargs):
        return real_popen([sys.executable, "-c", script], **kwargs)

    return popen


STOPPED_EXEC = f"import sys; sys.stderr.write({STOPPED_STDERR!r}); sys.exit(1)"
FROZEN_EXEC = "import time; time.sleep(60)"
FAKE_VANISH_EXEC = "import sys; sys.stderr.write('Error response from daemon: No such container: abc'); sys.exit(1)"
CODE_TIMEOUT_EXEC = "import sys; sys.exit(124)"


@pytest.fixture()
def warm_pool(monkeypatch):
    """A pool warmed before Docker went away: two idle python containers."""
    pool = docker_runner._Pool({IMAGE: 2}, default=1, workers=1)
    with pool._cond:
        pool._idle[IMAGE] = docker_runner.deque((f"warm-{n}", time.monotonic()) for n in range(2))
    monkeypatch.setattr(docker_runner, "_POOL", pool)
    started: list[str] = []

    def start(image: str) -> str:
        started.append(image)
        return f"fresh-{len(started)}"

    monkeypatch.setattr(docker_runner, "_start_container", start)
    # Short clocks so a backstop fires in well under a second.
    monkeypatch.setattr(executor, "RUN_TIMEOUT_S", 0.2)
    monkeypatch.setattr(docker_runner, "KILL_GRACE_S", 0.1)
    monkeypatch.setattr(docker_runner, "EXEC_OVERHEAD_S", 0.3)
    monkeypatch.setattr(get_settings(), "code_runner_backend", "docker")
    yield pool
    with pool._cond:
        pool._closing = True
        pool._queued.clear()
    # The removal thread must finish with the fake docker, never the real one.
    docker_runner._wait_for_removals(5)


def _use(monkeypatch, state: str, exec_script: str) -> Daemon:
    daemon = Daemon(state)
    monkeypatch.setattr(docker_runner, "_docker", daemon.docker)
    monkeypatch.setattr(docker_runner.subprocess, "Popen", _cli(exec_script))
    return daemon


def _idle(pool) -> list[str]:
    with pool._cond:
        return [cid for queue in pool._idle.values() for cid, _ in queue]


@pytest.mark.parametrize(("state", "script"), [("stopped", STOPPED_EXEC), ("frozen", FROZEN_EXEC)], ids=["stopped", "frozen"])
def test_docker_gone_after_warm_up_is_offline_on_run(monkeypatch, warm_pool, state, script):
    daemon = _use(monkeypatch, state, script)
    result = executor.run_tests(SPEC, "python", TWO_SUM_CODE, SPEC.examples)
    assert result.status == "offline", result.message
    assert result.message.startswith("Code runner offline")
    assert daemon.probes() >= 1
    assert _idle(warm_pool) == []  # the stale idle containers are dropped
    with warm_pool._cond:
        assert not any(warm_pool._queued.values())  # and nothing is queued against a dead daemon


@pytest.mark.parametrize(("state", "script"), [("stopped", STOPPED_EXEC), ("frozen", FROZEN_EXEC)], ids=["stopped", "frozen"])
def test_docker_gone_after_warm_up_is_not_run_on_submit(monkeypatch, warm_pool, state, script):
    _use(monkeypatch, state, script)
    record = code_execution_service.run_hidden_tests(SPEC, "python", TWO_SUM_CODE)
    assert record["status"] == "not_run"
    assert record["passed"] == 0 and record["tests"] == []


def test_docker_gone_resets_the_cached_runner_status(monkeypatch, warm_pool):
    _use(monkeypatch, "stopped", STOPPED_EXEC)
    monkeypatch.setattr(docker_runner, "_status_cache", (time.monotonic(), {"status": "ready", "languages": ["python"], "missing_images": []}))
    executor.run_tests(SPEC, "python", TWO_SUM_CODE, SPEC.examples)
    assert docker_runner._status_cache is None


def test_candidate_printing_no_such_container_is_failed_while_docker_answers(monkeypatch, warm_pool):
    daemon = _use(monkeypatch, "alive", FAKE_VANISH_EXEC)
    result = executor.run_tests(SPEC, "python", TWO_SUM_CODE, SPEC.examples)
    assert result.status == "error" and result.runtime_ms > 0
    assert daemon.probes() >= 1
    record = code_execution_service.run_hidden_tests(SPEC, "python", TWO_SUM_CODE)
    assert record["status"] == "failed" and record["passed"] == 0


def test_backstop_while_docker_answers_stays_a_timeout(monkeypatch, warm_pool):
    # e.g. a forked child holding fd 1 open past the run's clock: the candidate's doing.
    daemon = _use(monkeypatch, "alive", FROZEN_EXEC)
    result = executor.run_tests(SPEC, "python", TWO_SUM_CODE, SPEC.examples)
    assert result.status == "timeout"
    assert daemon.probes() == 1
    record = code_execution_service.run_hidden_tests(SPEC, "python", TWO_SUM_CODE)
    assert record["status"] == "failed"


def test_code_timeout_needs_no_probe(monkeypatch, warm_pool):
    daemon = _use(monkeypatch, "alive", CODE_TIMEOUT_EXEC)
    result = executor.run_tests(SPEC, "python", TWO_SUM_CODE, SPEC.examples)
    assert result.status == "timeout"
    assert daemon.probes() == 0


def test_offline_is_not_run_whatever_its_runtime():
    """The submit maps an explicit offline status to not_run; it does not rely on runtime_ms == 0."""
    from app.schemas.assessment import RunCodeResponse

    response = RunCodeResponse(
        status="offline", passed_count=0, failed_count=4, total_count=4, runtime_ms=140,
        test_results=[], stdout="", stderr="", message="Code runner offline: Docker is not answering",
    )
    record = code_execution_service.hidden_tests_record(response, "python", total=4)
    assert record["status"] == "not_run"


def test_full_run_budget_covers_the_daemon_probe():
    """A backstop plus the probe, after a full queue wait, still ends inside the report-time budget."""
    worst = (
        docker_runner.ACQUIRE_TIMEOUT_S
        + executor._time_limit("java")
        + docker_runner.KILL_GRACE_S
        + docker_runner.EXEC_OVERHEAD_S
        + docker_runner.PROBE_TIMEOUT_S
    )
    assert code_execution_service.full_run_budget_s("java") >= worst


# ---- SQL: the server's setup fails because Docker went away --------------------------------

SQL_SPEC = parse_execution_spec(
    {
        "kind": "sql",
        "languages": ["sql"],
        "schema_sql": "CREATE TABLE t(a int);",
        "examples": [{"name": "e", "expected_rows": [[1]]}],
        "reference": {"sql": "SELECT a FROM t"},
    }
)


@pytest.mark.parametrize(("alive", "status"), [(False, "offline"), (True, "error")], ids=["docker-gone", "docker-alive"])
def test_sql_setup_failure_is_offline_only_when_docker_is_gone(monkeypatch, alive, status):
    from app.services.sandbox import sql_runner

    def setup_fails(spec, tests, tag):
        raise sql_runner._SetupFailed(STOPPED_STDERR)

    monkeypatch.setattr(sql_runner, "_start_run", setup_fails)
    monkeypatch.setattr(docker_runner, "_daemon_alive", lambda: alive)
    result = sql_runner.run_sql_tests(SQL_SPEC, "SELECT 1", SQL_SPEC.examples)
    assert result.status == status
    if not alive:
        assert result.message.startswith("Code runner offline")
