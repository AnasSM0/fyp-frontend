"""docker_runner behaviour that needs no Docker daemon."""
import logging
import subprocess
import sys
import threading
import time

import pytest

from app.services.sandbox import docker_runner, executor, sql_runner
from app.services.sandbox.spec import parse_execution_spec


def test_stalled_stdin_cannot_hang_a_run(monkeypatch):
    # A CLI that never reads stdin: the tar write fills the pipe and would block forever.
    real_popen = subprocess.Popen

    def stalled_cli(args, **kwargs):
        return real_popen([sys.executable, "-c", "import time; time.sleep(60)"], **kwargs)

    monkeypatch.setattr(docker_runner.subprocess, "Popen", stalled_cli)
    monkeypatch.setattr(docker_runner, "EXEC_OVERHEAD_S", 0.5)
    files = {"big.txt": "x" * (4 * 1024 * 1024)}
    start = time.monotonic()
    result = docker_runner._exec("no-such-container", files, ["true"], 0.5)
    assert time.monotonic() - start < 10
    assert result.timed_out is True


def test_runner_status_cache_cannot_be_mutated_by_callers(monkeypatch):
    monkeypatch.setattr(docker_runner, "_status_cache", None)
    monkeypatch.setattr(
        docker_runner,
        "_probe_status",
        lambda: {"status": "ready", "languages": ["python"], "missing_images": ["hirdup-runner-cpp:1"]},
    )
    first = docker_runner.runner_status()
    first["languages"].append("cobol")
    first["missing_images"].clear()
    second = docker_runner.runner_status()
    assert second["languages"] == ["python"]
    assert second["missing_images"] == ["hirdup-runner-cpp:1"]


def test_warm_pool_defaults_to_built_languages(monkeypatch):
    monkeypatch.setattr(
        docker_runner,
        "runner_status",
        lambda: {"status": "ready", "languages": ["python"], "missing_images": ["hirdup-runner-java:1"]},
    )
    refilled = []
    monkeypatch.setattr(docker_runner._POOL, "refill", refilled.append)
    docker_runner.warm_pool()
    assert refilled == [docker_runner.IMAGES["python"]]



def test_warm_pool_skips_sql(monkeypatch):
    # The SQL server is one long-lived container started on demand, never pooled.
    monkeypatch.setattr(
        docker_runner,
        "runner_status",
        lambda: {"status": "ready", "languages": ["python", "sql"], "missing_images": []},
    )
    refilled = []
    monkeypatch.setattr(docker_runner._POOL, "refill", refilled.append)
    docker_runner.warm_pool()
    assert refilled == [docker_runner.IMAGES["python"]]


# ---- warm pool and removal queue (fake docker) ------------------------------------------


class FakeDocker:
    """Stands in for ``docker run -d`` and ``docker rm -f``: records start order, the
    most starts in flight at once and removal batches. While ``gate`` is clear, starts
    of the images in ``gated`` hang; while ``rm_gate`` is clear, removals hang."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.started: list[str] = []
        self.in_flight = 0
        self.max_in_flight = 0
        self.removed: list[list[str]] = []
        self.gate = threading.Event()
        self.gate.set()
        self.gated: set[str] = set()
        self.rm_gate = threading.Event()
        self.rm_gate.set()
        self.rm_entered = threading.Event()
        self._next = 0

    def start(self, image: str) -> str:
        with self.lock:
            self.started.append(image)
            self.in_flight += 1
            self.max_in_flight = max(self.max_in_flight, self.in_flight)
            self._next += 1
            container_id = f"{image}-{self._next}"
        if image in self.gated:
            self.gate.wait(10)
        time.sleep(0.02)
        with self.lock:
            self.in_flight -= 1
        return container_id

    def docker(self, args, *, timeout):
        assert args[:2] == ["rm", "-f"], args
        self.rm_entered.set()
        self.rm_gate.wait(10)
        with self.lock:
            self.removed.append(list(args[2:]))
        return subprocess.CompletedProcess(args, 0, b"", b"")

    def all_removed(self) -> list[str]:
        return [cid for batch in self.removed for cid in batch]

    def wait_started(self, count: int = 1) -> None:
        deadline = time.monotonic() + 5
        while len(self.started) < count and time.monotonic() < deadline:
            time.sleep(0.01)
        assert len(self.started) >= count


@pytest.fixture
def fake(monkeypatch):
    fake = FakeDocker()
    monkeypatch.setattr(docker_runner, "_start_container", fake.start)
    monkeypatch.setattr(docker_runner, "_docker", fake.docker)
    yield fake
    fake.gate.set()
    fake.rm_gate.set()
    docker_runner._wait_for_removals(5)


@pytest.fixture
def make_pool(fake):
    pools = []

    def make(sizes, *, default=1, workers=2):
        pool = docker_runner._Pool(sizes, default=default, workers=workers)
        pools.append(pool)
        return pool

    yield make
    fake.gate.set()
    for pool in pools:  # nothing left queued or idle, so the test pool's workers stay asleep
        pool.shutdown(5)


def _wait_full(pool, sizes, timeout=5.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with pool._cond:
            if all(len(pool._idle.get(image, ())) >= size for image, size in sizes.items()):
                return
        time.sleep(0.01)
    raise AssertionError(f"pool did not fill: {pool._idle}")


def test_pool_honours_per_image_sizes(fake, make_pool):
    pool = make_pool({"a": 3}, default=1)
    pool.refill("a")
    pool.refill("z")
    _wait_full(pool, {"a": 3, "z": 1})
    time.sleep(0.1)
    assert sorted(fake.started) == ["a", "a", "a", "z"]


def test_default_pool_sizes_cover_the_back_to_back_bursts():
    sizes = docker_runner.POOL_SIZES
    assert sizes[docker_runner.IMAGES["javascript"]] == sizes[docker_runner.IMAGES["typescript"]] >= 6
    assert sizes[docker_runner.IMAGES["python"]] >= 4
    assert sizes[docker_runner.IMAGES["java"]] >= 4
    assert docker_runner.SQL_IMAGE not in sizes


def test_pool_never_has_more_than_two_starts_in_flight(fake, make_pool):
    sizes = {"a": 4, "b": 4, "c": 4}
    pool = make_pool(sizes)
    for image in sizes:
        pool.refill(image)
    _wait_full(pool, sizes)
    assert len(fake.started) == 12
    assert fake.max_in_flight <= 2


def test_first_run_after_a_docker_restart_succeeds_and_drops_the_dead_idle_containers(fake, make_pool, monkeypatch):
    # Docker Desktop restarted: every idle container of the image is gone, not just one.
    image = docker_runner.IMAGES["python"]
    pool = make_pool({image: 4})
    dead = [f"dead-{n}" for n in range(4)]
    with pool._cond:
        pool._idle[image] = docker_runner.deque((cid, time.monotonic()) for cid in dead)
    monkeypatch.setattr(docker_runner, "_POOL", pool)
    used = []

    def fake_exec(container_id, files, command, timeout_s):
        used.append(container_id)
        if container_id.startswith("dead-"):
            return docker_runner.ContainerResult(
                1, "", f"Error response from daemon: No such container: {container_id}", False, 5,
            )
        return docker_runner.ContainerResult(0, "ok", "", False, 5)

    monkeypatch.setattr(docker_runner, "_exec", fake_exec)
    result = docker_runner.run_container("python", {}, ["true"], timeout_s=1)
    assert result.stdout == "ok", result
    assert used[0] == "dead-0" and not used[1].startswith("dead-")
    docker_runner._wait_for_removals(5)
    assert set(dead) <= set(fake.all_removed())
    with pool._cond:
        assert not any(cid.startswith("dead-") for cid, _ in pool._idle[image])


def test_pool_gives_every_image_one_container_before_any_gets_a_second(fake, make_pool):
    sizes = {"a": 3, "b": 3, "c": 3}
    pool = make_pool(sizes)
    with pool._cond:  # all queued before a worker can pick, as warm_pool's refills usually are
        for image in sizes:
            pool._refill_locked(image)
    _wait_full(pool, sizes)
    assert set(fake.started[:3]) == {"a", "b", "c"}


def test_take_hands_out_an_idle_container_while_refills_are_stuck(fake, make_pool):
    pool = make_pool({"a": 2})
    pool.refill("a")
    _wait_full(pool, {"a": 2})
    fake.gated.add("a")
    fake.gate.clear()  # refills now hang
    start = time.monotonic()
    first, second = pool.take("a"), pool.take("a")
    assert time.monotonic() - start < 0.5
    assert first != second


def test_drained_image_is_refilled_before_a_fuller_one(fake, make_pool):
    pool = make_pool({"a": 2, "b": 4}, workers=1)
    with pool._cond:
        pool._idle["a"] = docker_runner.deque([("a-x", time.monotonic()), ("a-y", time.monotonic())])
    fake.gated.add("b")
    fake.gate.clear()
    pool.refill("b")  # b's first start hangs on the only worker; three more of b queue behind it
    fake.wait_started(1)
    pool.take("a")
    pool.take("a")  # a is now empty: its refills go ahead of b's backlog
    fake.gated.clear()
    fake.gate.set()
    _wait_full(pool, {"a": 2, "b": 4})
    assert fake.started[:2] == ["b", "a"]


def test_take_starts_a_queued_container_itself_when_the_workers_are_busy(fake, make_pool):
    pool = make_pool({"a": 2, "b": 2}, workers=1)
    fake.gated.add("b")
    fake.gate.clear()
    pool.refill("b")
    fake.wait_started(1)
    pool.refill("a")  # queued behind the stuck worker
    start = time.monotonic()
    container_id = pool.take("a")
    assert time.monotonic() - start < 1
    assert container_id.startswith("a-")
    with pool._cond:
        assert pool._queued["a"] == 2  # the slot it took was queued again


def test_wait_ready_waits_for_a_queued_start(fake, make_pool):
    pool = make_pool({"a": 1, "b": 1}, workers=1)
    fake.gated.add("b")
    fake.gate.clear()
    pool.refill("b")
    fake.wait_started(1)
    pool.refill("a")  # only queued: no start for a is in flight yet
    threading.Timer(0.2, fake.gate.set).start()
    assert pool.wait_ready("a", 5) is True


def test_removals_are_batched(fake):
    fake.rm_gate.clear()
    docker_runner._remove_async("c1")
    assert fake.rm_entered.wait(5)
    for container_id in ("c2", "c3", "c4"):
        docker_runner._remove_async(container_id)
    fake.rm_gate.set()
    docker_runner._wait_for_removals(5)
    assert fake.removed == [["c1"], ["c2", "c3", "c4"]]


def test_shutdown_removes_every_idle_container_and_the_pool_refills_after(fake, make_pool):
    sizes = {"a": 2, "b": 3}
    pool = make_pool(sizes)
    for image in sizes:
        pool.refill(image)
    _wait_full(pool, sizes)
    with pool._cond:
        idle = {cid for queue in pool._idle.values() for cid, _ in queue}
    pool.shutdown(5)
    assert idle <= set(fake.all_removed())
    assert not docker_runner._removal_queue and not docker_runner._removing
    assert not any(pool._idle.values()) and not any(pool._queued.values())
    pool.refill("a")
    _wait_full(pool, {"a": 2})


def test_idle_container_near_expiry_is_replaced_in_the_background(fake, make_pool):
    pool = make_pool({"a": 2})
    pool.refill("a")
    _wait_full(pool, {"a": 2})
    with pool._cond:
        old_id, _ = pool._idle["a"][0]
        pool._idle["a"][0] = (old_id, time.monotonic() - docker_runner.RECYCLE_AGE_S - 1)
        pool._cond.notify_all()
    deadline = time.monotonic() + 5
    ids = [old_id]
    while time.monotonic() < deadline:
        with pool._cond:
            ids = [cid for cid, _ in pool._idle["a"]]
        if old_id not in ids and len(ids) == 2:
            break
        time.sleep(0.01)
    docker_runner._wait_for_removals(5)
    assert old_id in fake.all_removed()
    assert old_id not in ids and len(ids) == 2
    assert len(fake.started) == 3


def test_runner_status_reports_the_sql_image(monkeypatch):
    listing = "hirdup-runner-python:1\nhirdup-runner-sql:1\n"
    monkeypatch.setattr(
        docker_runner,
        "_docker",
        lambda args, timeout: subprocess.CompletedProcess(args, 0, listing.encode(), b""),
    )
    status = docker_runner._probe_status()
    assert status["languages"] == ["python", "sql"]
    assert docker_runner.SQL_IMAGE not in status["missing_images"]
    monkeypatch.setattr(
        docker_runner,
        "_docker",
        lambda args, timeout: subprocess.CompletedProcess(args, 0, b"hirdup-runner-python:1\n", b""),
    )
    status = docker_runner._probe_status()
    assert "sql" not in status["languages"]
    assert docker_runner.SQL_IMAGE in status["missing_images"]


# ---- SQL runner (no Docker) ---------------------------------------------------------------

SQL_SPEC = parse_execution_spec(
    {
        "kind": "sql",
        "languages": ["sql"],
        "schema_sql": "CREATE TABLE t(a int);",
        "examples": [{"name": "e", "expected_rows": [[1]]}],
        "reference": {"sql": "SELECT a FROM t"},
    }
)


def test_sql_questions_route_to_the_sql_runner(monkeypatch):
    calls = []
    monkeypatch.setattr(sql_runner, "run_sql_tests", lambda spec, query, tests: calls.append(query) or "routed")
    assert executor.run_tests(SQL_SPEC, "sql", "SELECT 1", SQL_SPEC.examples) == "routed"
    assert calls == ["SELECT 1"]
    wrong = executor.run_tests(SQL_SPEC, "python", "SELECT 1", SQL_SPEC.examples)
    assert wrong.status == "error"
    assert calls == ["SELECT 1"]


def test_sql_runner_surprise_is_an_error_result_and_logged(monkeypatch, caplog):
    def boom(spec, query, tests):
        raise RuntimeError("surprise")

    monkeypatch.setattr(sql_runner, "run_sql_tests", boom)
    with caplog.at_level(logging.ERROR, logger=executor.__name__):
        result = executor.run_tests(SQL_SPEC, "sql", "SELECT 1", SQL_SPEC.examples)
    assert result.status == "error"
    assert result.total_count == 1
    records = [r for r in caplog.records if r.name == executor.__name__]
    assert records and records[0].exc_info and "surprise" in str(records[0].exc_info[1])


def test_sql_run_deadline_is_the_code_run_deadline():
    assert sql_runner.RUN_DEADLINE_S == executor.RUN_TIMEOUT_S


def test_sql_each_statement_gets_what_is_left_of_the_run_budget():
    script = sql_runner._candidate_script(["run_x", "run_x_1"], "SELECT 1", sql_runner._new_tag())
    # one deadline for the whole set, taken on the server when the script starts
    assert script.count("AS hirdup_deadline \\gset") == 1
    budget = "least(3000, :hirdup_deadline - "
    assert script.count(budget) == 2
    assert script.index("hirdup_deadline \\gset") < script.index(budget)
    assert "SET LOCAL statement_timeout" not in script


def test_sql_setup_disables_jit_and_analyzes_after_schema_and_seed():
    spec = parse_execution_spec(
        {
            "kind": "sql", "languages": ["sql"], "schema_sql": "CREATE TABLE t (id int);",
            "examples": [
                {"name": "plain", "expected_rows": [[1]]},
                {"name": "seeded", "seed_sql": "INSERT INTO t VALUES (1);", "expected_rows": [[1]]},
            ],
            "reference": {"sql": "SELECT 1"},
        }
    )
    tests = spec.examples
    run = sql_runner._plan_run(tests)
    tag = sql_runner._new_tag()
    script = sql_runner._setup_script(run, spec, tests, tag)
    assert f"ALTER ROLE {run.role} SET jit = off;" in script
    assert script.index("SET jit = off") < script.index(f"\\connect {run.role}\n")
    # one fixed-text, user-tables-only ANALYZE per database, each after that database's schema/seed
    marker = "DO $hirdup_analyze$"
    assert script.count(marker) == 2
    assert "ANALYZE;" not in script  # no bare ANALYZE: it would walk every system catalog
    first = script.index(marker)
    assert script.index("CREATE TABLE t") < first < script.index(f"CREATE DATABASE {run.databases[1]}")
    seed_at = script.index("INSERT INTO t VALUES (1);")
    second = script.index(marker, seed_at)
    assert script.index("GRANT", seed_at) < second < script.index("\\connect postgres\n", seed_at)


def test_sql_server_keeps_wal_small_and_container_config_is_labelled(monkeypatch):
    assert "ALTER SYSTEM SET max_wal_size = '64MB'" in sql_runner._INIT_SQL
    assert "ALTER SYSTEM SET min_wal_size = '32MB'" in sql_runner._INIT_SQL
    # two concurrent spilling queries must fit the data tmpfs's ~60 MB peak margin
    assert "ALTER SYSTEM SET temp_file_limit = '16MB'" in sql_runner._INIT_SQL
    assert sql_runner._INIT_SQL.index("temp_file_limit") < sql_runner._INIT_SQL.index("pg_reload_conf()")
    first = sql_runner._config_id()
    monkeypatch.setattr(sql_runner, "SQL_LOCKDOWN_FLAGS", [*sql_runner.SQL_LOCKDOWN_FLAGS, "--x"])
    assert sql_runner._config_id() != first


@pytest.mark.parametrize(
    "query,clean",
    [
        ("SELECT 1;", "SELECT 1"),
        ("SELECT 1 ;\n ; \n", "SELECT 1"),
        ("  SELECT 1  ", "  SELECT 1"),
        ("SELECT ';'", "SELECT ';'"),
    ],
)
def test_sql_trailing_semicolons_are_stripped(query, clean):
    assert sql_runner._clean_query(query) == clean


def test_sql_query_is_only_ever_inside_a_fresh_dollar_quote():
    query = "SELECT 1 \\! echo pwned\n\\c postgres"
    first, second = sql_runner._new_tag(), sql_runner._new_tag()
    assert first != second
    script = sql_runner._candidate_script(["run_x", "run_x"], query, first)
    quoted = f"${first}${query}${first}$"
    assert script.count(quoted) == 2
    # with the quoted copies taken out, nothing of the query is left for psql to read
    assert "pwned" not in script.replace(quoted, "")
    assert "\\c postgres" not in script.replace(quoted, "")


def test_sql_query_containing_the_tag_is_refused():
    tag = sql_runner._new_tag()
    with pytest.raises(sql_runner.QueryRefused):
        sql_runner._quote(f"SELECT 1 ${tag}$ x", tag)


@pytest.mark.parametrize("query", ["", "  ;\n", "SELECT 1\x00"])
def test_sql_empty_or_nul_query_is_an_error_without_a_run(query, monkeypatch):
    monkeypatch.setattr(sql_runner, "ensure_sql_sandbox", lambda: pytest.fail("must not start the server"))
    result = sql_runner.run_sql_tests(SQL_SPEC, query, SQL_SPEC.examples)
    assert result.status == "error"
    assert result.test_results[0].passed is False


def test_sql_without_tests_runs_nothing(monkeypatch):
    monkeypatch.setattr(sql_runner, "ensure_sql_sandbox", lambda: pytest.fail("must not start the server"))
    result = sql_runner.run_sql_tests(SQL_SPEC, "SELECT 1", [])
    assert result.status == "passed"
    assert result.total_count == 0
    assert result.stdout == ""


def test_sql_result_rows_are_positional():
    rows = sql_runner._parse_result('{"rows":[{"a":1,"a":2.50,"j":{"x":[1,{"y":null}]},"?column?":"s"}]}')
    assert rows == {"rows": [[1, 2.5, {"x": [1, {"y": None}]}, "s"]]}
    assert sql_runner._parse_result('{"error":"division by zero","code":"22012"}') == {
        "error": "division by zero", "code": "22012",
    }
