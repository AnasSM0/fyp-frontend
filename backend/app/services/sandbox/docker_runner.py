"""Run code in locked, single-use Docker containers.

Every container gets the global lock-down flags (no network, 256 MB, one CPU,
64 pids, read-only root, /work tmpfs, uid 1000, no capabilities) and runs exactly
one job before it is removed.

Docker Desktop handles container starts and removals roughly one at a time, about
1.5-3 s each (a start overlapping a removal takes 7 s or more), while a run's exec
takes well under a second. So a pool keeps ``POOL_SIZES[image]`` idle containers
per image already started (``sleep``-ing, also removed when that sleep ends), sized
to absorb a burst of back-to-back runs. Two worker threads refill it, emptiest
image first, so the daemon never gets a flood of starts; idle containers near the
end of their sleep are replaced in the background. A run takes one, streams its
files in as a tar over ``docker exec -i`` into ``/work/src`` (``/src`` in the
images links there), runs the command under ``timeout`` and queues the container
for removal: one thread removes queued containers in batches (``docker rm -f a b
...``), which costs the daemon less than one removal each. No host paths are mounted.
"""
from __future__ import annotations

import atexit
import copy
import io
import subprocess
import tarfile
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass

from app.services.sandbox.spec import Language

IMAGES: dict[Language, str] = {
    "python": "hirdup-runner-python:1",
    "javascript": "hirdup-runner-node:1",
    "typescript": "hirdup-runner-node:1",
    "java": "hirdup-runner-java:1",
    "cpp": "hirdup-runner-cpp:1",
}
# SQL runs in one long-lived server container (sql_runner), not in the pool.
SQL_IMAGE = "hirdup-runner-sql:1"

RUNNER_LABEL = "hirdup-runner=1"
# Lets this process find (and tests check) only its own containers.
SESSION_LABEL = f"hirdup-runner-session={uuid.uuid4().hex[:12]}"

LOCKDOWN_FLAGS = [
    "--network", "none",
    "--memory", "256m", "--memory-swap", "256m",
    "--cpus", "1",
    "--pids-limit", "64",
    "--read-only",
    "--tmpfs", "/work:rw,size=64m,exec",
    "--user", "1000:1000",
    "--security-opt", "no-new-privileges",
    "--cap-drop", "ALL",
]

OUTPUT_CAP = 64 * 1024
KILL_GRACE_S = 1  # after the timeout's TERM, KILL follows this much later
EXEC_OVERHEAD_S = 5  # docker exec round trip allowance before we kill the container
START_TIMEOUT_S = 60
# A run that could have failed on the runner's side (no output and an exit that is not
# the code's timeout or kill, or the host backstop) asks the daemon if it is still there.
PROBE_TIMEOUT_S = 5.0
# Idle containers kept per image: the longest burst of back-to-back runs served with no
# wait (node serves both JavaScript and TypeScript). An idle one is a sleeping process
# (about 0.4 MB in its cgroup, plus Docker's few MB per container).
POOL_SIZES: dict[str, int] = {
    IMAGES["javascript"]: 6,
    IMAGES["python"]: 4,
    IMAGES["java"]: 4,
    IMAGES["cpp"]: 3,
}
POOL_SIZE = 2  # any other image
START_WORKERS = 2  # container starts in flight at once (a run's own cold start aside)
IDLE_LIFETIME_S = 1800  # an idle container's sleep; it removes itself after this
IDLE_MAX_AGE_S = IDLE_LIFETIME_S - 300  # never hand out one that is about to expire
RECYCLE_AGE_S = IDLE_MAX_AGE_S - 300  # replace idle ones this old while nothing else is starting
RECYCLE_CHECK_S = 30.0
REMOVE_BATCH = 16

# Per process: the API must run as one uvicorn worker (no --workers > 1), or the limit and the startup SQL sweep break.
RUN_SEMAPHORE = threading.BoundedSemaphore(2)
ACQUIRE_TIMEOUT_S = 20.0
STATUS_TTL_S = 30.0

# The tar arrives on stdin; the command follows as "$@" so nothing is re-quoted.
_EXEC_SCRIPT = (
    'mkdir -p /work/src && tar -x -C /work/src -f - && cd /work && '
    'exec timeout -k {grace} {limit} "$@"'
)


class RunnerBusy(RuntimeError):
    """No run slot freed up within ``ACQUIRE_TIMEOUT_S``."""


class RunnerOffline(RuntimeError):
    """Docker or the language image is not available."""


@dataclass
class ContainerResult:
    exit_code: int
    stdout: str
    stderr: str
    timed_out: bool
    duration_ms: int
    # The docker CLI itself did not return in time and was killed here (the host
    # backstop): a stuck daemon, or code holding the exec's stdout open.
    host_killed: bool = False


# ---- helpers ------------------------------------------------------------------


def _docker(args: list[str], *, timeout: float) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(["docker", *args], capture_output=True, timeout=timeout)
    except FileNotFoundError as exc:
        raise RunnerOffline("the docker command is not installed") from exc
    except subprocess.TimeoutExpired as exc:
        raise RunnerOffline(f"docker {args[0]} did not answer within {timeout:g} s") from exc


def _tar(files: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        for name, content in files.items():
            data = content.encode("utf-8")
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o644
            archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


def _read_capped(stream, sink: list[bytes]) -> None:
    """Keep the first ``OUTPUT_CAP`` bytes; drain the rest so the writer never blocks."""
    kept = 0
    while chunk := stream.read(8192):
        if kept < OUTPUT_CAP:
            sink.append(chunk[: OUTPUT_CAP - kept])
            kept += len(sink[-1])
    stream.close()


def _feed(stdin, data: bytes) -> None:
    try:
        stdin.write(data)
    except (OSError, ValueError):
        pass  # the exec died or was killed; its exit code and stderr say why
    finally:
        try:
            stdin.close()
        except OSError:
            pass


def _decode(parts: list[bytes]) -> str:
    return b"".join(parts).decode("utf-8", "replace")


# ---- removal --------------------------------------------------------------------

_removal_queue: list[str] = []
_removing = 0  # containers in the batch being removed now
_remover: threading.Thread | None = None
_removals_cond = threading.Condition()


def _remove_async(container_id: str) -> None:
    """Queue ``container_id`` for ``docker rm -f``; one thread removes the queue in batches."""
    global _remover
    with _removals_cond:
        _removal_queue.append(container_id)
        if _remover is None or not _remover.is_alive():
            _remover = threading.Thread(target=_remove_queued, name="hirdup-runner-rm", daemon=True)
            _remover.start()
        _removals_cond.notify_all()


def _remove_queued() -> None:
    global _removing
    while True:
        with _removals_cond:
            while not _removal_queue:
                _removals_cond.wait()
            batch = _removal_queue[:REMOVE_BATCH]
            del _removal_queue[:REMOVE_BATCH]
            _removing = len(batch)
        try:
            _docker(["rm", "-f", *batch], timeout=60)
        except Exception:
            pass  # Docker is gone: each idle sleep ends and --rm removes the container anyway
        finally:
            with _removals_cond:
                _removing = 0
                _removals_cond.notify_all()


def _wait_for_removals(timeout: float) -> None:
    deadline = time.monotonic() + timeout
    with _removals_cond:
        while _removal_queue or _removing:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return
            _removals_cond.wait(remaining)


# ---- warm pool ------------------------------------------------------------------


def _start_container(image: str) -> str:
    done = _docker(
        [
            "run", "-d", "--rm", "--pull", "never",
            "--label", RUNNER_LABEL, "--label", SESSION_LABEL,
            *LOCKDOWN_FLAGS,
            image, "sleep", str(IDLE_LIFETIME_S),
        ],
        timeout=START_TIMEOUT_S,
    )
    if done.returncode != 0:
        detail = done.stderr.decode("utf-8", "replace").strip().splitlines()
        raise RunnerOffline(f"could not start {image}: {detail[-1] if detail else 'docker run failed'}")
    return done.stdout.decode().strip()


class _Pool:
    """Idle started containers per image, refilled by ``workers`` threads.

    ``_queued`` counts starts waiting for a worker, ``_starting`` starts in flight on
    a worker; both count as "coming" when working out how many more to start.
    """

    def __init__(self, sizes: dict[str, int] | None = None, default: int = POOL_SIZE, workers: int = START_WORKERS) -> None:
        self.sizes = dict(POOL_SIZES if sizes is None else sizes)
        self.default = default
        self.workers = workers
        self._idle: dict[str, deque[tuple[str, float]]] = {}
        self._queued: dict[str, int] = {}
        self._starting: dict[str, int] = {}
        self._threads: list[threading.Thread] = []
        self._closing = False
        self._cond = threading.Condition()

    def size(self, image: str) -> int:
        return self.sizes.get(image, self.default)

    def take(self, image: str) -> str:
        """An idle started container for ``image``; waits for one already starting,
        otherwise starts one here (raising ``RunnerOffline`` if that fails)."""
        with self._cond:
            while True:
                idle = self._idle.setdefault(image, deque())
                while idle:
                    container_id, started = idle.popleft()
                    if time.monotonic() - started < IDLE_MAX_AGE_S:
                        self._refill_locked(image)
                        return container_id
                    _remove_async(container_id)
                if self._starting.get(image):
                    self._cond.wait(START_TIMEOUT_S)
                    continue
                if self._queued.get(image):
                    self._queued[image] -= 1  # its turn would come anyway: start it here, now
                break
        container_id = _start_container(image)  # cold start; raises RunnerOffline
        self.refill(image)
        return container_id

    def refill(self, image: str) -> None:
        with self._cond:
            self._refill_locked(image)

    def flush(self, image: str) -> None:
        """Drop every idle container of ``image`` (one vanished, so Docker restarted and
        the rest are gone too) and start fresh ones."""
        with self._cond:
            idle = self._idle.setdefault(image, deque())
            while idle:
                _remove_async(idle.popleft()[0])
            self._refill_locked(image)

    def flush_all(self) -> None:
        """Docker is gone: drop every image's idle containers and queued starts, and
        start nothing. The next run cold-starts (raising ``RunnerOffline`` while
        Docker is still down) and refills the pool once Docker is back."""
        with self._cond:
            self._queued.clear()
            for idle in self._idle.values():
                while idle:
                    _remove_async(idle.popleft()[0])
            self._cond.notify_all()

    def _refill_locked(self, image: str) -> None:
        if self._closing:
            return
        idle = len(self._idle.setdefault(image, deque()))
        missing = self.size(image) - idle - self._queued.get(image, 0) - self._starting.get(image, 0)
        if missing <= 0:
            return
        self._queued[image] = self._queued.get(image, 0) + missing
        self._threads = [thread for thread in self._threads if thread.is_alive()]
        while len(self._threads) < self.workers:
            thread = threading.Thread(target=self._work, name="hirdup-runner-start", daemon=True)
            self._threads.append(thread)
            thread.start()
        self._cond.notify_all()

    def _next_locked(self) -> str | None:
        """The queued image with the fewest containers idle or starting (ties: first queued)."""
        queued = [image for image, count in self._queued.items() if count > 0]
        if not queued:
            return None
        return min(queued, key=lambda image: len(self._idle.get(image, ())) + self._starting.get(image, 0))

    def _recycle_locked(self) -> bool:
        """While nothing is starting, replace the oldest idle container past ``RECYCLE_AGE_S``,
        so a run after a long pause does not find every container expired at once."""
        if self._closing or any(self._queued.values()) or any(self._starting.values()):
            return False
        now = time.monotonic()
        aged = [(idle[0][1], image) for image, idle in self._idle.items() if idle and now - idle[0][1] >= RECYCLE_AGE_S]
        if not aged:
            return False
        image = min(aged)[1]
        _remove_async(self._idle[image].popleft()[0])
        self._refill_locked(image)
        return True

    def _work(self) -> None:
        while True:
            with self._cond:
                while (image := self._next_locked()) is None:
                    if not self._recycle_locked():
                        self._cond.wait(RECYCLE_CHECK_S)
                self._queued[image] -= 1
                self._starting[image] = self._starting.get(image, 0) + 1
            try:
                container_id = _start_container(image)
            except Exception:  # RunnerOffline, or a surprise: the next take starts (and reports) its own
                container_id = None
            with self._cond:
                self._starting[image] -= 1
                if container_id and self._closing:
                    _remove_async(container_id)
                elif container_id:
                    self._idle.setdefault(image, deque()).append((container_id, time.monotonic()))
                self._cond.notify_all()

    def wait_ready(self, image: str, timeout: float) -> bool:
        deadline = time.monotonic() + timeout
        with self._cond:
            while not self._idle.get(image):
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not (self._queued.get(image) or self._starting.get(image)):
                    return False
                self._cond.wait(remaining)
            return True

    def shutdown(self, timeout: float) -> None:
        deadline = time.monotonic() + timeout
        with self._cond:
            self._closing = True
            self._queued.clear()
            while any(self._starting.values()):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._cond.wait(remaining)
            for idle in self._idle.values():
                while idle:
                    _remove_async(idle.popleft()[0])
            self._closing = False
        _wait_for_removals(max(0.0, deadline - time.monotonic()))


_POOL = _Pool()


def warm_pool(languages: list[str] | None = None, *, wait: bool = False, timeout: float = 90.0) -> None:
    """Start idle containers for ``languages`` (default: those whose image is built);
    optionally wait for one each."""
    if languages is None:
        languages = runner_status()["languages"]
    images = {IMAGES[lang] for lang in languages if lang in IMAGES}  # type: ignore[index]
    for image in images:
        _POOL.refill(image)
    if wait:
        for image in images:
            _POOL.wait_ready(image, timeout)


def shutdown_pool(timeout: float = 60.0) -> None:
    """Remove idle containers and wait for pending removals. The pool refills on next use."""
    _POOL.shutdown(timeout)


atexit.register(shutdown_pool, 30.0)


# ---- running --------------------------------------------------------------------


def _exec(container_id: str, files: dict[str, str], command: list[str], timeout_s: float) -> ContainerResult:
    script = _EXEC_SCRIPT.format(grace=KILL_GRACE_S, limit=f"{timeout_s:g}")
    started = time.monotonic()
    try:
        process = subprocess.Popen(
            ["docker", "exec", "-i", container_id, "sh", "-c", script, "sh", *command],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
    except FileNotFoundError as exc:
        raise RunnerOffline("the docker command is not installed") from exc
    out: list[bytes] = []
    err: list[bytes] = []
    readers = [
        threading.Thread(target=_read_capped, args=(process.stdout, out), daemon=True),
        threading.Thread(target=_read_capped, args=(process.stderr, err), daemon=True),
    ]
    # The tar is written from a thread: if the CLI or daemon stalls before reading
    # stdin, the write blocks, and only the deadline below (which kills the CLI) ends it.
    writer = threading.Thread(target=_feed, args=(process.stdin, _tar(files)), daemon=True)
    for thread in (*readers, writer):
        thread.start()
    timed_out = host_killed = False
    try:
        exit_code = process.wait(timeout_s + KILL_GRACE_S + EXEC_OVERHEAD_S)
    except subprocess.TimeoutExpired:
        # Killing the CLI does not stop the process inside; removing the container does.
        timed_out = host_killed = True
        process.kill()
        exit_code = process.wait()
    for thread in (*readers, writer):
        thread.join(5)
    duration_ms = int((time.monotonic() - started) * 1000)
    # timeout(1) exits 124 after TERM; 137 is KILL, which is a timeout only if the clock ran out
    # (otherwise the memory cap killed it).
    if exit_code == 124 or (exit_code == 137 and duration_ms >= timeout_s * 1000):
        timed_out = True
    return ContainerResult(exit_code, _decode(out), _decode(err), timed_out, duration_ms, host_killed)


def run_container(language: Language, files: dict[str, str], command: list[str], *, timeout_s: float) -> ContainerResult:
    """Run ``command`` in a fresh locked container with ``files`` placed in ``/src``.

    Raises ``RunnerBusy`` when no slot frees up within ``ACQUIRE_TIMEOUT_S`` and
    ``RunnerOffline`` when Docker or the image is unavailable.
    """
    image = IMAGES[language]
    if not RUN_SEMAPHORE.acquire(timeout=ACQUIRE_TIMEOUT_S):
        raise RunnerBusy(f"more than {ACQUIRE_TIMEOUT_S:g} s waiting for a free runner")
    try:
        result = _exec_once(image, files, command, timeout_s)
        if not result.stdout and _container_vanished(result.stderr):
            # An idle container can vanish (Docker restarted): the others went with it,
            # so drop them all and retry once on a fresh one.
            _POOL.flush(image)
            result = _exec_once(image, files, command, timeout_s)
        if _maybe_runner_fault(result) and not _daemon_alive():
            # Docker stopped or froze after the pool warmed up: the idle containers are
            # stale, and the result says nothing about the code.
            _POOL.flush_all()
            _forget_status()
            raise RunnerOffline("Docker is not answering")
        return result
    finally:
        RUN_SEMAPHORE.release()


def _maybe_runner_fault(result: ContainerResult) -> bool:
    """A result the runner, not the code, may have caused. Only a probe decides: the
    code can write anything to stderr (even "No such container") and can hold the
    exec's stdout open past the backstop."""
    if result.host_killed:
        return True
    return not result.stdout and result.exit_code not in (0, 124, 137)


def _daemon_alive() -> bool:
    """True when the Docker daemon answers within ``PROBE_TIMEOUT_S``."""
    try:
        done = _docker(["version", "--format", "{{.Server.Version}}"], timeout=PROBE_TIMEOUT_S)
    except RunnerOffline:  # no CLI, or the daemon did not answer in time
        return False
    return done.returncode == 0 and bool(done.stdout.strip())


def _exec_once(image: str, files: dict[str, str], command: list[str], timeout_s: float) -> ContainerResult:
    container_id = _POOL.take(image)
    try:
        return _exec(container_id, files, command, timeout_s)
    finally:
        _remove_async(container_id)


def _container_vanished(stderr: str) -> bool:
    return stderr.startswith("Error response from daemon:") and (
        "No such container" in stderr or "is not running" in stderr
    )


# ---- status -----------------------------------------------------------------------

_status_cache: tuple[float, dict] | None = None
_status_lock = threading.Lock()


def runner_status() -> dict:
    """``{"status": "ready"|"offline", "languages": [...], "missing_images": [...]}``, cached 30 s.

    Ready means Docker answers and at least one language image is built; images
    not built yet are listed in ``missing_images``. ``"sql"`` is listed once its
    image is built: its server container starts on the first SQL run.
    """
    global _status_cache
    with _status_lock:
        if _status_cache and time.monotonic() - _status_cache[0] < STATUS_TTL_S:
            return copy.deepcopy(_status_cache[1])
        status = _probe_status()
        _status_cache = (time.monotonic(), status)
        return copy.deepcopy(status)


def _forget_status() -> None:
    """Drop the cached status, so the next ``runner_status`` asks Docker again. No lock:
    a probe in progress holds it for up to 15 s, and that probe sees the same Docker."""
    global _status_cache
    _status_cache = None


def _probe_status() -> dict:
    wanted = sorted({*IMAGES.values(), SQL_IMAGE})
    try:
        listing = _docker(["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"], timeout=15)
    except RunnerOffline:
        return {"status": "offline", "languages": [], "missing_images": wanted}
    if listing.returncode != 0:
        return {"status": "offline", "languages": [], "missing_images": wanted}
    present = set(listing.stdout.decode("utf-8", "replace").split())
    languages = [lang for lang, image in IMAGES.items() if image in present]
    if SQL_IMAGE in present:
        languages.append("sql")
    return {
        "status": "ready" if languages else "offline",
        "languages": languages,
        "missing_images": [image for image in wanted if image not in present],
    }
