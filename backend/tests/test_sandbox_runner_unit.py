"""docker_runner behaviour that needs no Docker daemon."""
import logging
import subprocess
import sys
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
