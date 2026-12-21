"""Run a candidate's SQL query against throwaway PostgreSQL databases.

One long-lived server container, ``hirdup-sql-sandbox`` (image
``hirdup-runner-sql:1``), locked down like the code runners but with 128 pids and
512 MB, is started on demand by ``ensure_sql_sandbox``. Every run then:

1. as the admin (OS user ``postgres``, peer auth), creates a login role
   ``run_<hex>`` (not superuser, no CREATEDB, no CREATEROLE) with a random
   password, and a database of the same name that it owns, with CONNECT revoked
   from PUBLIC. ``schema_sql`` is applied, ``hirdup_runner.run(text)`` is
   installed and the role gets read access. A test with ``seed_sql`` gets its own
   copy of that database with the seed applied, so no seed reaches another test;
2. as OS user ``nobody`` with the role's password, so never as the superuser,
   runs each test in a READ ONLY transaction with ``statement_timeout = 3000``,
   cut to what is left of the 5 s the whole test set gets (``RUN_DEADLINE_S``).
   ``hirdup_runner.run`` opens the query as a cursor, which only accepts exactly
   one row-returning statement, and returns its rows as one line of JSON. A
   statement timeout stops the run;
3. drops the databases (``WITH (FORCE)``, which also ends a query still running)
   and the role, whatever happened.

psql never reads candidate text as psql input: the query only appears inside a
dollar-quoted literal whose tag is a fresh random token, and psql does not look
for backslash commands or variables inside dollar quotes. ``schema_sql`` and
``seed_sql`` travel the same way and run through ``EXECUTE``. Expected rows
never enter the container.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import secrets
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.schemas.assessment import CodeTestResult, RunCodeResponse
from app.services.sandbox import docker_runner
from app.services.sandbox.compare import rows_equal
from app.services.sandbox.docker_runner import RunnerOffline
from app.services.sandbox.spec import ExecutionSpec

logger = logging.getLogger(__name__)

SQL_CONTAINER = "hirdup-sql-sandbox"
SOCKET_DIR = "/var/run/postgresql"
CONFIG_LABEL = "hirdup-runner-sql-config"
STATEMENT_TIMEOUT_MS = 3000
# The whole candidate step, every test included: executor.RUN_TIMEOUT_S (not
# imported, since executor imports this module). The server-side budget leaves
# room for docker exec and connecting, so the server normally cancels the
# statement (a clean timeout) before the docker exec deadline kills the client.
RUN_DEADLINE_S = 5.0
EXEC_ALLOWANCE_MS = 700
ADMIN_TIMEOUT_S = 30.0
READY_TIMEOUT_S = 30.0
MAX_ROWS = 1000
MAX_RESULT_KB = 256
RESULT_MARK = "@@SQL@@ "
TIMEOUT_SQLSTATE = "57014"  # query_canceled: the statement timeout fired

# docker_runner.LOCKDOWN_FLAGS with the server's needs: 128 pids and 640 MB, tmpfs
# for the data directory and the socket, and the image's own non-root postgres
# user (uid 70), which owns the cluster. The data tmpfs (320 MB) holds up to two
# overlapping runs of a dozen databases (~7 MB each) plus a small WAL; tmpfs pages
# count against --memory, so the cgroup gets 320 MB for them plus 320 MB for the
# server (shared_buffers 32 MB, 20 connections).
SQL_LOCKDOWN_FLAGS = [
    "--network", "none",
    "--memory", "640m", "--memory-swap", "640m",
    "--cpus", "1",
    "--pids-limit", "128",
    "--read-only",
    "--tmpfs", "/var/lib/postgresql/data:rw,size=320m,uid=70,gid=70,mode=0700",
    "--tmpfs", f"{SOCKET_DIR}:rw,size=1m,uid=70,gid=70,mode=0755",
    "--user", "70:70",
    "--security-opt", "no-new-privileges",
    "--cap-drop", "ALL",
]

_PSQL = ["psql", "-X", "-q", "-A", "-t", "-h", SOCKET_DIR]

# Once, when the server is up: run roles may connect to their own databases only.
_INIT_SQL = """
REVOKE ALL ON DATABASE postgres FROM PUBLIC;
REVOKE ALL ON DATABASE template1 FROM PUBLIC;
ALTER SYSTEM SET min_wal_size = '32MB';
ALTER SYSTEM SET max_wal_size = '64MB';
ALTER SYSTEM SET checkpoint_timeout = '30s';
ALTER SYSTEM SET wal_recycle = off;
ALTER SYSTEM SET wal_init_zero = off;
ALTER SYSTEM SET temp_file_limit = '16MB';
SELECT pg_reload_conf();
CHECKPOINT;
"""
# The ALTER SYSTEM lines above keep the data directory (a 320 MB tmpfs) from filling.
# Every run copies up to a dozen databases (about 7 MB of base files and 7 MB of WAL
# each): with the default 80 MB min_wal_size the idle server already holds ~112 MB of WAL
# and two overlapping runs fill the disk. temp_file_limit caps the temporary files one
# session may spill (big sorts and hashes) at 16 MB, so two concurrent candidate queries
# stay inside the ~60 MB left at peak. They are applied here, not only in the image's
# hirdup.conf, so an existing container picks them up without an image rebuild
# (postgresql.auto.conf overrides hirdup.conf; a run role cannot change either).

# Installed in every run database by the admin. SECURITY INVOKER (the default) on
# purpose: the query runs with the run role's rights only. OTHERS does not catch
# query_canceled, so a statement timeout ends the run instead of one test.
_RUN_FUNCTION = """
CREATE SCHEMA hirdup_runner;
CREATE FUNCTION hirdup_runner.run(query text) RETURNS text LANGUAGE plpgsql AS $hirdup_fn$
DECLARE
  r record;
  rows text := '';
  n integer := 0;
BEGIN
  FOR r IN EXECUTE query LOOP
    n := n + 1;
    rows := rows || CASE WHEN n > 1 THEN ',' ELSE '' END || pg_catalog.row_to_json(r)::text;
    IF n > @MAX_ROWS@ OR pg_catalog.length(rows) > @MAX_CHARS@ THEN
      RETURN pg_catalog.json_build_object(
        'error', 'The query returned more than @MAX_ROWS@ rows or @MAX_KB@ KB')::text;
    END IF;
  END LOOP;
  -- JSON strings never hold a raw line break, but embedded json values may: keep one line.
  RETURN pg_catalog.translate('{"rows":[' || rows || ']}', E'\\n\\r', '  ');
EXCEPTION WHEN OTHERS THEN
  RETURN pg_catalog.json_build_object('error', SQLERRM, 'code', SQLSTATE)::text;
END
$hirdup_fn$;
REVOKE ALL ON FUNCTION hirdup_runner.run(text) FROM PUBLIC;
""".replace("@MAX_ROWS@", str(MAX_ROWS)).replace("@MAX_CHARS@", str(MAX_RESULT_KB * 1024)).replace(
    "@MAX_KB@", str(MAX_RESULT_KB)
)

# Read access to whatever schema_sql / seed_sql created (``{role}`` is ours).
_GRANT_READ = """
DO $hirdup_grant$
DECLARE s name;
BEGIN
  FOR s IN SELECT nspname FROM pg_catalog.pg_namespace
           WHERE nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('information_schema', 'hirdup_runner') LOOP
    EXECUTE pg_catalog.format('GRANT USAGE ON SCHEMA %I TO {role}', s);
    EXECUTE pg_catalog.format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO {role}', s);
    EXECUTE pg_catalog.format('GRANT SELECT ON ALL SEQUENCES IN SCHEMA %I TO {role}', s);
  END LOOP;
END
$hirdup_grant$;
"""


class QueryRefused(ValueError):
    """Text that cannot be passed safely (it contains the run's quote tag)."""


class _SetupFailed(RuntimeError):
    """schema_sql or seed_sql did not apply: the question's fault, not the candidate's."""


class _SandboxGone(RunnerOffline):
    """The server container vanished (stopped, removed, Docker restarted)."""


# ---- quoting -------------------------------------------------------------------------


def _new_tag() -> str:
    return f"hirdup_{secrets.token_hex(16)}"


def _quote(text: str, tag: str) -> str:
    """``text`` as a dollar-quoted literal that psql passes through untouched."""
    if tag in text:
        raise QueryRefused("the text contains the run's quote tag")
    return f"${tag}${text}${tag}$"


def _execute_block(text: str, tag: str) -> str:
    """Admin-side: run trusted multi-statement ``text`` (schema_sql, seed_sql) via EXECUTE."""
    return f"DO ${tag}_do$ BEGIN EXECUTE {_quote(text, tag)}; END ${tag}_do$;\n"


def _clean_query(query: str) -> str:
    """Trailing whitespace and semicolons removed, so ``SELECT ...;`` is one statement."""
    clean = query.rstrip()
    while clean.endswith(";"):
        clean = clean[:-1].rstrip()
    return clean


# ---- docker / psql -----------------------------------------------------------------


def _vanished(stderr: str) -> bool:
    return "Error response from daemon" in stderr and ("No such container" in stderr or "is not running" in stderr)


def _psql(user: str, args: list[str], script: str, *, timeout: float, env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    """``psql`` inside the server container as OS user ``user``, reading ``script`` from stdin."""
    env_flags = [flag for name in (env or {}) for flag in ("-e", name)]
    try:
        done = subprocess.run(
            ["docker", "exec", "-i", "-u", user, "-e", "PGCLIENTENCODING=UTF8", *env_flags, SQL_CONTAINER, *_PSQL, *args],
            input=script.encode("utf-8"), capture_output=True, timeout=timeout,
            env={**os.environ, **env} if env else None,
        )
    except FileNotFoundError as exc:
        raise RunnerOffline("the docker command is not installed") from exc
    if done.returncode != 0 and _vanished(done.stderr.decode("utf-8", "replace")):
        _forget_sandbox()
        raise _SandboxGone("the SQL server container stopped")
    return done


def _admin_psql(script: str, *, stop_on_error: bool = True) -> subprocess.CompletedProcess:
    try:
        return _psql(
            "postgres",
            ["-v", f"ON_ERROR_STOP={1 if stop_on_error else 0}", "-U", "postgres", "-d", "postgres"],
            script, timeout=ADMIN_TIMEOUT_S,
        )
    except subprocess.TimeoutExpired as exc:
        raise RunnerOffline(f"the SQL server did not answer within {ADMIN_TIMEOUT_S:g} s") from exc


def _first_error(stderr: str) -> str:
    """The first ERROR/FATAL line of psql's stderr, without psql's ``psql:<stdin>:N:`` prefix."""
    for line in stderr.splitlines():
        for level in ("ERROR:", "FATAL:"):
            if level in line:
                return line[line.index(level):].strip()
    return stderr.strip().splitlines()[-1] if stderr.strip() else "unknown error"


# ---- the server container ------------------------------------------------------------

_sandbox_lock = threading.Lock()
_sandbox_ready = False


def _forget_sandbox() -> None:
    global _sandbox_ready
    _sandbox_ready = False


def ensure_sql_sandbox() -> None:
    """Start ``hirdup-sql-sandbox`` unless it is running, and wait until it accepts connections.

    Idempotent and thread-safe. Raises ``RunnerOffline`` when Docker or the image
    is unavailable or the server does not come up.
    """
    global _sandbox_ready
    with _sandbox_lock:
        if _sandbox_ready:
            return
        state = docker_runner._docker(
            ["inspect", "-f", '{{.State.Running}} {{index .Config.Labels "' + CONFIG_LABEL + '"}}', SQL_CONTAINER], timeout=15
        )
        fields = state.stdout.decode().split() if state.returncode == 0 else []
        running = bool(fields) and fields[0] == "true"
        # A container started by an older version has older flags (memory, tmpfs size):
        # replace it, once, when this process first meets it.
        if running and fields[1:] != [_config_id()]:
            running = False
        if not running:
            if state.returncode == 0:  # ours, but stopped: replace it
                docker_runner._docker(["rm", "-f", SQL_CONTAINER], timeout=60)
            _start_sandbox()
        _wait_ready()
        done = _admin_psql(_INIT_SQL)
        if done.returncode != 0:
            raise RunnerOffline(f"the SQL server could not be prepared: {_first_error(done.stderr.decode('utf-8', 'replace'))}")
        _sandbox_ready = True


def _config_id() -> str:
    """Identifies the container's flags, so a container made with older ones is replaced."""
    return hashlib.sha1(" ".join(SQL_LOCKDOWN_FLAGS).encode()).hexdigest()[:10]


def _start_sandbox() -> None:
    done = docker_runner._docker(
        [
            "run", "-d", "--rm", "--pull", "never", "--name", SQL_CONTAINER,
            "--label", docker_runner.RUNNER_LABEL, "--label", "hirdup-runner-sql=1",
            "--label", f"{CONFIG_LABEL}={_config_id()}",
            *SQL_LOCKDOWN_FLAGS,
            docker_runner.SQL_IMAGE,
        ],
        timeout=docker_runner.START_TIMEOUT_S,
    )
    if done.returncode != 0:
        detail = done.stderr.decode("utf-8", "replace").strip()
        if "Conflict" in detail:  # another process started it a moment ago
            return
        last = detail.splitlines()[-1] if detail else "docker run failed"
        raise RunnerOffline(f"could not start {docker_runner.SQL_IMAGE}: {last}")


def _wait_ready() -> None:
    deadline = time.monotonic() + READY_TIMEOUT_S
    while True:
        done = docker_runner._docker(
            ["exec", "-u", "postgres", SQL_CONTAINER, "pg_isready", "-q", "-h", SOCKET_DIR], timeout=15
        )
        if done.returncode == 0:
            return
        if _vanished(done.stderr.decode("utf-8", "replace")):
            raise RunnerOffline("the SQL server stopped while starting")
        if time.monotonic() >= deadline:
            raise RunnerOffline(f"the SQL server was not ready within {READY_TIMEOUT_S:g} s")
        time.sleep(0.2)


# ---- one run -------------------------------------------------------------------------


@dataclass
class _Run:
    role: str
    password: str
    databases: list[str]  # per test, in test order
    created: list[str] = field(default_factory=list)  # base first, then the seeded copies

    @property
    def base(self) -> str:
        return self.role


def _plan_run(tests: list[dict]) -> _Run:
    role = f"run_{uuid.uuid4().hex}"
    databases = [f"{role}_{i}" if test.get("seed_sql") else role for i, test in enumerate(tests)]
    return _Run(role=role, password=secrets.token_hex(24), databases=databases,
                created=[role, *sorted(set(databases) - {role}, key=databases.index)])


# Admin-side, outside any READ ONLY transaction, after schema and seed: freshly seeded tables
# have no statistics and the planner's default estimates can pick slow plans (and, with JIT,
# a long compile). Runs in the setup step, under ADMIN_TIMEOUT_S, not the candidate's budget.
# Fixed text, nothing from the spec or the candidate is interpolated. User tables only: a bare
# ANALYZE also walks every system catalog (about 70-120 ms per database against about 3 ms).
_ANALYZE = (
    "DO $hirdup_analyze$ DECLARE r record; BEGIN "
    "FOR r IN SELECT schemaname, tablename FROM pg_catalog.pg_tables "
    "WHERE schemaname NOT IN ('pg_catalog', 'information_schema') LOOP "
    "EXECUTE format('ANALYZE %I.%I', r.schemaname, r.tablename); "
    "END LOOP; END $hirdup_analyze$;\n"
)


def _setup_script(run: _Run, spec: ExecutionSpec, tests: list[dict], tag: str) -> str:
    role, grant = run.role, _GRANT_READ.format(role=run.role)
    parts = [
        f"CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS "
        f"CONNECTION LIMIT 2 PASSWORD '{run.password}';\n",
        f"ALTER ROLE {role} SET statement_timeout = {STATEMENT_TIMEOUT_MS};\n",
        # JIT compile time counts against the statement timeout and these queries are far too
        # small to benefit from it. A candidate may SET jit in its own session; that only
        # risks its own timeout.
        f"ALTER ROLE {role} SET jit = off;\n",
        f"CREATE DATABASE {role} OWNER {role} TEMPLATE template0;\n",
        f"REVOKE ALL ON DATABASE {role} FROM PUBLIC;\n",
        f"\\connect {role}\n",
        _execute_block(spec.schema_sql or "", tag),
        _RUN_FUNCTION,
        f"GRANT USAGE ON SCHEMA hirdup_runner TO {role};\n",
        f"GRANT EXECUTE ON FUNCTION hirdup_runner.run(text) TO {role};\n",
        grant,
        _ANALYZE,
        "\\connect postgres\n",
    ]
    for index, test in enumerate(tests):
        if not test.get("seed_sql"):
            continue
        copy = run.databases[index]
        parts += [
            f"CREATE DATABASE {copy} OWNER {role} TEMPLATE {role};\n",
            f"REVOKE ALL ON DATABASE {copy} FROM PUBLIC;\n",
            f"\\connect {copy}\n",
            _execute_block(test["seed_sql"], tag),
            grant,  # the seed may create tables too
            _ANALYZE,
            "\\connect postgres\n",
        ]
    return "".join(parts)


def _create_run(spec: ExecutionSpec, tests: list[dict], tag: str) -> _Run:
    """A role and its seeded databases. Raises ``_SetupFailed`` or ``RunnerOffline``,
    dropping whatever was created."""
    run = _plan_run(tests)
    try:
        script = _setup_script(run, spec, tests, tag)
        done = _admin_psql(script)
        if done.returncode != 0:
            raise _SetupFailed(_first_error(done.stderr.decode("utf-8", "replace")))
    except QueryRefused as exc:
        _drop_run(run)
        raise _SetupFailed(str(exc)) from exc
    except BaseException:
        _drop_run(run)
        raise
    return run


def _drop_run(run: _Run) -> None:
    """Drop the run's databases and role; ``WITH (FORCE)`` ends any session still in them."""
    script = "".join(f"DROP DATABASE IF EXISTS {name} WITH (FORCE);\n" for name in reversed(run.created))
    script += f"DROP ROLE IF EXISTS {run.role};\n"
    try:
        done = _admin_psql(script, stop_on_error=False)
        if done.returncode != 0 or b"ERROR" in done.stderr:
            logger.warning("could not drop SQL run %s: %s", run.role, done.stderr.decode("utf-8", "replace")[:500])
    except RunnerOffline as exc:  # a server that is gone took the databases with it
        logger.warning("could not drop SQL run %s: %s", run.role, exc)


def _candidate_script(databases: list[str], query: str, tag: str) -> str:
    """One READ ONLY transaction per test; ``databases[0]`` is the connection psql starts with.

    The run's deadline is taken on the server when the script starts and kept in a
    psql variable (client-side: the candidate cannot change it). Each statement
    gets 3 s or what is left of the budget, at least 1 ms (0 would mean no limit).
    psql does not interpolate variables inside the query's dollar quote.
    """
    quoted = _quote(query, tag)
    budget_ms = int(RUN_DEADLINE_S * 1000) - EXEC_ALLOWANCE_MS
    parts = [
        "\\set VERBOSITY verbose\n",
        f"SELECT (extract(epoch FROM clock_timestamp()) * 1000)::bigint + {budget_ms} AS hirdup_deadline \\gset\n",
    ]
    current = databases[0]
    for index, database in enumerate(databases):
        if database != current:
            parts.append(f"\\connect {database}\n")
            current = database
        parts += [
            "BEGIN READ ONLY;\n",
            "SELECT set_config('statement_timeout', greatest(1, "
            f"least({STATEMENT_TIMEOUT_MS}, :hirdup_deadline - (extract(epoch FROM clock_timestamp()) * 1000)::bigint)"
            ")::text, true) AS hirdup_timeout \\gset\n",
            f"SELECT '{RESULT_MARK}{index} ' || hirdup_runner.run({quoted});\n",
            "ROLLBACK;\n",
        ]
    return "".join(parts)


@dataclass
class _Outcome:
    stdout: str
    stderr: str
    timed_out: bool
    duration_ms: int


def _run_candidate(run: _Run, query: str, tag: str) -> _Outcome:
    script = _candidate_script(run.databases, query, tag)
    started = time.monotonic()
    try:
        done = _psql(
            "nobody", ["-v", "ON_ERROR_STOP=1", "-U", run.role, "-d", run.databases[0]], script,
            timeout=RUN_DEADLINE_S, env={"PGPASSWORD": run.password},
        )
    except subprocess.TimeoutExpired as exc:
        # The server keeps going until _drop_run's WITH (FORCE) ends the session.
        return _Outcome(_decode(exc.stdout), _decode(exc.stderr), True, int((time.monotonic() - started) * 1000))
    stderr = _decode(done.stderr)
    timed_out = f"ERROR:  {TIMEOUT_SQLSTATE}:" in stderr
    return _Outcome(_decode(done.stdout), stderr, timed_out, int((time.monotonic() - started) * 1000))


def _decode(data: bytes | None) -> str:
    return (data or b"").decode("utf-8", "replace")


# ---- results ---------------------------------------------------------------------------


class _Pairs(list):
    """A JSON object kept as its (key, value) pairs: row columns keep their order and
    duplicate names (``SELECT a.id, b.id``)."""


def _plain(value: Any) -> Any:
    if isinstance(value, _Pairs):
        return {key: _plain(item) for key, item in value}
    if isinstance(value, list):
        return [_plain(item) for item in value]
    return value


def _parse_result(text: str) -> dict[str, Any]:
    """``{"rows": [[col, ...], ...]}`` (positional) or ``{"error", "code"}``."""
    data = dict(json.loads(text, object_pairs_hook=_Pairs))
    if "rows" in data:
        return {"rows": [[_plain(value) for _, value in row] for row in data["rows"]]}
    return {"error": str(data.get("error")), "code": data.get("code")}


def _parse_output(stdout: str, count: int) -> tuple[dict[int, dict[str, Any]], list[str]]:
    results: dict[int, dict[str, Any]] = {}
    stray: list[str] = []
    for line in stdout.splitlines():
        if line.startswith(RESULT_MARK):
            index, _, payload = line[len(RESULT_MARK):].partition(" ")
            try:
                position = int(index)
                if 0 <= position < count:
                    results[position] = _parse_result(payload)
                    continue
            except Exception:  # unreadable: kept as plain output below
                pass
        if line.strip():
            stray.append(line)
    return results, stray


def _dump(value: Any) -> str:
    try:
        return json.dumps(value)
    except Exception:
        return "<value could not be displayed>"


def _judge(test: dict[str, Any], result: dict[str, Any] | None, missing: str) -> CodeTestResult:
    name = str(test.get("name", ""))
    expected_rows = test.get("expected_rows", [])
    expected = _dump(expected_rows)
    if result is None:
        return CodeTestResult(name=name, passed=False, expected_output=expected, error=missing)
    if "error" in result:
        return CodeTestResult(name=name, passed=False, expected_output=expected, error=result["error"])
    actual = result["rows"]
    try:
        passed, error = rows_equal(actual, expected_rows, order_matters=bool(test.get("order_matters"))), None
    except Exception as exc:  # a comparison that blows up fails this test, never the run
        passed, error = False, f"could not compare the rows: {type(exc).__name__}"
    return CodeTestResult(name=name, passed=passed, expected_output=expected, actual_output=_dump(actual), error=error)


def _response(status: str, tests: list[dict], results: list[CodeTestResult], message: str, *,
              stdout: str = "", stderr: str = "", runtime_ms: int = 0) -> RunCodeResponse:
    passed = sum(1 for r in results if r.passed)
    return RunCodeResponse(
        status=status, passed_count=passed, failed_count=len(tests) - passed, total_count=len(tests),
        runtime_ms=runtime_ms, memory_mb=None, test_results=results,
        stdout=stdout[: docker_runner.OUTPUT_CAP], stderr=stderr[: docker_runner.OUTPUT_CAP], message=message,
    )


def _not_run(status: str, tests: list[dict], message: str) -> RunCodeResponse:
    results = [CodeTestResult(name=str(t.get("name", "")), passed=False, error=message) for t in tests]
    return _response(status, tests, results, message)


def _judge_outcome(tests: list[dict], outcome: _Outcome) -> RunCodeResponse:
    results, stray = _parse_output(outcome.stdout, len(tests))
    if outcome.timed_out:
        missing = (f"Timed out: the query ran longer than {STATEMENT_TIMEOUT_MS / 1000:g} s, "
                   f"or the tests together longer than {RUN_DEADLINE_S:g} s")
    else:
        missing = f"No result: the run stopped early ({_first_error(outcome.stderr)})"
    judged = [_judge(test, results.get(index), missing) for index, test in enumerate(tests)]
    passed = sum(1 for r in judged if r.passed)
    if outcome.timed_out:
        status, message = "timeout", missing
    elif len(results) < len(tests):
        status, message = "error", missing
    elif passed == len(tests):
        status, message = "passed", f"All {len(tests)} tests passed"
    else:
        status, message = "failed", f"{passed} of {len(tests)} tests passed"
        errors = [result["error"] for result in results.values() if "error" in result]
        if len(errors) == len(tests):  # the same query failed everywhere: say why up front
            message = f"Your query failed: {errors[0]}"
    stdout = "\n".join(stray) + "\n" if stray else ""
    return _response(status, tests, judged, message, stdout=stdout, stderr=outcome.stderr,
                     runtime_ms=outcome.duration_ms)


def run_sql_tests(spec: ExecutionSpec, query: str, tests: list[dict]) -> RunCodeResponse:
    """Run ``query`` against each test's freshly seeded database and compare the rows."""
    if not tests:  # e.g. a question without hidden tests: nothing to run
        return _response("passed", tests, [], "No tests to run")
    clean = _clean_query(query)
    if not clean.strip():
        return _not_run("error", tests, "Write a query first")
    if "\x00" in clean:
        return _not_run("error", tests, "The query contains a NUL character")
    try:
        clean.encode("utf-8")
    except UnicodeEncodeError:
        return _not_run("error", tests, "The query is not valid text")
    tag = _new_tag()
    if tag in clean:  # a fresh random token: cannot happen, but never pass it on
        return _not_run("error", tests, "The query could not be passed to the database")

    if not docker_runner.RUN_SEMAPHORE.acquire(timeout=docker_runner.ACQUIRE_TIMEOUT_S):
        return _not_run("busy", tests, "The code runner is busy. Try again in a moment.")
    try:
        try:
            run = _start_run(spec, tests, tag)
        except _SetupFailed as exc:
            if not docker_runner._daemon_alive():  # Docker stopped: psql's exec said "error during connect"
                _forget_sandbox()
                return _not_run("offline", tests, "Code runner offline: Docker is not answering")
            return _not_run("error", tests, f"This question's database could not be set up: {exc}")
        except RunnerOffline as exc:
            return _not_run("offline", tests, f"Code runner offline: {exc}")
        try:
            outcome = _run_candidate(run, clean, tag)
        except RunnerOffline as exc:
            return _not_run("offline", tests, f"Code runner offline: {exc}")
        finally:
            _drop_run(run)
    finally:
        docker_runner.RUN_SEMAPHORE.release()
    return _judge_outcome(tests, outcome)


def _start_run(spec: ExecutionSpec, tests: list[dict], tag: str) -> _Run:
    try:
        ensure_sql_sandbox()
        return _create_run(spec, tests, tag)
    except _SandboxGone:  # the server went away under us: start a fresh one, once
        ensure_sql_sandbox()
        return _create_run(spec, tests, tag)


# ---- startup sweep ---------------------------------------------------------------------

_LIST_RUNS_SQL = (
    "SELECT 'd ' || datname FROM pg_catalog.pg_database WHERE datname LIKE 'run\\_%'\n"
    "UNION ALL SELECT 'r ' || rolname FROM pg_catalog.pg_roles WHERE rolname LIKE 'run\\_%';\n"
)
_RUN_DATABASE = re.compile(r"run_[0-9a-f]{32}(_[0-9]+)?")
_RUN_ROLE = re.compile(r"run_[0-9a-f]{32}")


def sweep_orphan_runs() -> int:
    """Drop ``run_*`` databases and roles left behind by a process that was killed mid-run.

    Holds both run slots while it works, so no run of this process is in progress;
    other processes are not considered (the API runs one worker: see
    ``docker_runner.RUN_SEMAPHORE``). Returns how many objects it dropped; 0 when the
    slots stayed busy. Raises ``RunnerOffline`` when the server cannot be reached.
    """
    held = 0
    try:
        for _ in range(2):
            if not docker_runner.RUN_SEMAPHORE.acquire(timeout=docker_runner.ACQUIRE_TIMEOUT_S):
                logger.warning("skipped the SQL orphan sweep: the runner stayed busy")
                return 0
            held += 1
        listing = _admin_psql(_LIST_RUNS_SQL)
        if listing.returncode != 0:
            raise RunnerOffline(f"could not list SQL runs: {_first_error(listing.stderr.decode('utf-8', 'replace'))}")
        databases: list[str] = []
        roles: list[str] = []
        for line in listing.stdout.decode("utf-8", "replace").splitlines():
            kind, _, name = line.strip().partition(" ")
            if kind == "d" and _RUN_DATABASE.fullmatch(name):
                databases.append(name)
            elif kind == "r" and _RUN_ROLE.fullmatch(name):
                roles.append(name)
        if not databases and not roles:
            return 0
        script = "".join(f"DROP DATABASE IF EXISTS {name} WITH (FORCE);\n" for name in databases)
        script += "".join(f"DROP ROLE IF EXISTS {name};\n" for name in roles)
        done = _admin_psql(script, stop_on_error=False)
        if done.returncode != 0 or b"ERROR" in done.stderr:
            logger.warning("SQL orphan sweep incomplete: %s", done.stderr.decode("utf-8", "replace")[:500])
        logger.info("SQL orphan sweep dropped %s databases and %s roles", len(databases), len(roles))
        return len(databases) + len(roles)
    finally:
        for _ in range(held):
            docker_runner.RUN_SEMAPHORE.release()
