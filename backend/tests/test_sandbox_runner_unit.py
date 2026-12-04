"""docker_runner behaviour that needs no Docker daemon."""
import subprocess
import sys
import time

from app.services.sandbox import docker_runner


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
