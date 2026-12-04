# Code runner: demo runbook

Coding questions run the candidate's code against hidden tests in locked Docker
containers. Python, JavaScript, TypeScript, Java and C++ share a pool of warm, single-use
containers. SQL questions run in one long-lived PostgreSQL container,
`hirdup-sql-sandbox`, with a fresh database and login role per run. Design:
`docs/superpowers/specs/2026-12-03-code-runner-design.md`. Code:
`backend/app/services/sandbox/`.

Run Code runs the visible examples. Submit Answer runs the examples plus the hidden
tests on the server. A runnable coding question scores 70% hidden tests and 30% AI
grade, and that question is 25% of the interview score.

## Start order

Run these in order on the demo laptop (PowerShell, from the repository root):

1. **Docker Desktop.** Start it and wait until `docker info` answers.
2. **Images**, the first time and after any change under `backend/sandbox/`:

   ```powershell
   cd backend
   .\.venv\Scripts\python.exe scripts\build_sandbox_images.py
   ```

   This builds `hirdup-runner-python:1`, `-node:1` (JavaScript and TypeScript),
   `-java:1`, `-cpp:1` and `-sql:1`. With Docker's layer cache a rebuild takes about
   a minute. The first build pulls the base images and needs the internet.
3. **Backend** (still in `backend`):

   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
   ```

   - Run exactly one worker: no `--workers`. The limit of 2 runs at a time and the
     SQL clean-up on startup are per process.
   - For the demo, also leave out `--reload`. Each reload restarts the process and
     warms a new pool, and the old pool's idle containers linger until they expire.
   - On startup a background thread starts `hirdup-sql-sandbox` (if it is not
     running), drops runs a killed process left behind, and fills the pool. A
     stopped or slow Docker never delays or fails startup.
4. **Frontend** (repository root): `npm run dev`. The app is on http://localhost:3000.

`CODE_RUNNER_BACKEND` selects the runner. `docker` is the default. `off` turns running
off: Run Code shows the runner offline, and coding answers are scored by the AI only.
Hosts without Docker, such as Vercel, use `off`.

## Health check

```powershell
curl http://localhost:8000/health
# {"status":"ok","database":"ok","code_runner":"ready"}
```

- **`"code_runner": "ready"`** means `CODE_RUNNER_BACKEND=docker`, Docker answers, and
  all five images are built.
  - It does **not** mean the pool is warm. Allow about a minute after startup; see
    Timings.
  - To see the pool, run `docker ps --filter label=hirdup-runner=1`. When it is full
    it lists 17 pool containers plus `hirdup-sql-sandbox`.
- **`"code_runner": "offline"`** means one of these:
  - the runner is set to `off`;
  - Docker does not answer;
  - an image is missing.

  The answer is cached for 30 seconds, so a fix shows up within 30 s.
- **What the candidate sees while offline:**
  - The interview screen shows "Code runner offline", disables Run Code, and checks
    again every 30 s.
  - Submit Answer still saves the answer. Its tests are stored as "not run" and tried
    again when the report is generated.
  - If they still cannot run then, the question is scored on the AI part only, and
    the report says "Tests could not be run".

## Timings

Measured on 4 December 2026 on the demo laptop: Windows 11, Docker Desktop 28.4.0 on
WSL2, 12 CPUs and 20 GB for Docker. All images were built, and `hirdup-sql-sandbox`
was already running.

"Cold" is the coldest state reachable without restarting Docker Desktop:
- a freshly started backend;
- no pool containers;
- every run through the real API (`POST /assessments/sessions/{id}/questions/{qid}/run-code`).

The test code was each language's reference solution for
`backend-exponential-backoff-retry-helper-intermediate` (3 examples), and
`database-running-total-window-intermediate` for SQL (2 examples). A comment with the
run number made every run's code different. "Client" is the HTTP round trip. "Server"
is the container's own time (`runtime_ms`), including the compile for Java and C++.

**Startup** (from launching uvicorn):

| Event | Time |
| --- | --- |
| `/health` answers `code_runner: ready` | 2.7 s |
| First pool container up | 6.2 s |
| Pool full (17 containers: 6 node, 4 python, 4 java, 3 cpp) | 59.6 s |

**Runs** (client / server, ms):

| Language | First run right after start (pool still filling) | First run once the pool is full | Warm, human pace: median of 5 (max) | Target |
| --- | --- | --- | --- | --- |
| Python | 3102 / 421 | 497 / 453 | 463 / 421 (564) | < 2 s |
| JavaScript | 7538 / 328 | 336 / 296 | 356 / 311 (495) | < 2 s |
| TypeScript | 5846 / 421 | 380 / 343 | 447 / 390 (829) | < 2 s |
| Java | 5173 / 953 | 1101 / 1031 | 1041 / 1000 (1198) | < 4 s |
| C++ | 878 / 843 | 1555 / 1453 | 980 / 938 (1048) | < 4 s |
| SQL | 1116 / 280 | 1514 / 343 | 1261 / 328 (1435) | (none set) |

- **Human pace:** the languages took turns with 2 s between runs, so about 12 s passed
  between two runs of one language. All within target after warm-up: the slowest
  warm run was 0.83 s for Python, JavaScript and TypeScript, and 1.2 s for Java and C++.
- **Right after start:** the first runs wait for container starts while the pool fills
  (3 to 7.5 s). Warm up before the demo; see Demo prep.
- **Cold C++ compile:**
  - 843 ms (compile plus 3 tests) for the first C++ run, 25 s after start, while the
    pool was still filling.
  - Under heavy Docker load (the docker test suite running), earlier C++ compiles came
    close to the 10 s compile limit.
- **SQL:** client time is about 1 s above server time. That second is the per-run
  database and role setup and the clean-up.
- **Back-to-back bursts:** we also ran five runs of one language with no pause
  between them, right after one run per language.
  - Once a language's idle containers are used up, the next run waits for a fresh
    container start: 5 to 12 s here.
  - Medians were: Python 548 ms, JavaScript 392, TypeScript 4334 (node's 6 containers
    were already used by the JavaScript burst), Java 1334, C++ 1316 and SQL 1264.
    The worst single runs were 10.5 s (Python), 9.9 s (TypeScript), 11.8 s (Java) and
    6.6 s (C++).
  - The pool refills in the background, two starts at a time. At the human pace
    above (about 12 s between two runs of one language), no run waited.

## Demo prep

- **Warm Docker a few minutes before the demo.**
  - Start the backend at least 2 minutes ahead and check `/health`.
  - Then run one question in each language once: Python, JavaScript, TypeScript,
    Java, C++ and SQL. This loads the JVM and the compilers and checks every image
    end to end.
  - Don't build images, run `pytest -m docker`, or start other heavy containers
    during the demo.
- **Use a fresh or reset candidate account for the final demo run.**
  - A candidate never gets the same question twice. After about 10 sessions on one
    account, the non-coding slots start drifting to other roles' questions. This is
    existing behaviour, not part of the code runner.
  - The coding slot always stays runnable and on-role. After about 19 sessions it
    starts repeating questions.
  - Sign up a new candidate, or reset the demo account, for the run the examiners
    see.
- **Keep `ENABLE_RAG_ASSESSMENT` off** (the default). The RAG dataset folder has
  duplicate question ids (`full_stack_demo.json` against the core dataset), so its
  coding questions are not demo-ready.
- **Single worker, no `--reload`**, as in Start order.
- To stop the backend, press Ctrl+C. On a clean exit the runner removes the pool's
  idle containers (an `atexit` hook; not timed in this rehearsal, which stopped its
  servers with a forced kill). If `docker ps --filter label=hirdup-runner=1` still
  lists pool containers afterwards, they remove themselves within 30 minutes.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| **Docker frozen or stopped**: `docker info` hangs or fails, `/health` turns `offline`, runs answer "Code runner offline" | Docker Desktop stopped answering (this happened twice under the long full `pytest -m docker` suite) or was quit. A run that fails without output, or whose `docker exec` hangs past the backstop, asks the daemon (`docker version`, 5 s) before judging the code: if Docker does not answer, the run is "Code runner offline", the pool's stale containers are dropped and `/health` is checked again. Interviews carry on: answers are saved with their tests "not run", and the tests run when the report is generated (if Docker is still down then, the question is scored by the AI part only and the report says "Tests could not be run"). A frozen Docker makes a Run take about 16 s before it says offline for Python, JavaScript and TypeScript (the 11 s backstop plus the 5 s probe), about 27 s for Java and C++ (22 s backstop plus the probe). Run Code stays disabled while the runner is offline. Fix: quit Docker Desktop from the tray, start it again and wait for `docker info`, then restart the backend so it rebuilds the pool and the SQL sandbox. Never run the whole docker test suite on the demo day. |
| **Runner offline** while Docker works | Check `CODE_RUNNER_BACKEND` (must be `docker`), then `docker images hirdup-runner-*`: all five must exist. Build any missing one with `scripts\build_sandbox_images.py`. The status is cached for 30 s, and the interview screen checks again every 30 s. |
| **SQL sandbox missing or restarted** (`docker ps --filter name=hirdup-sql-sandbox` empty, or a SQL run fails once) | The runner restarts it by itself on the next SQL run: a run that finds the server gone starts it again and retries. That first run takes about 10 s (the test that removes the container and runs again took 12.7 s). It also starts it on backend startup. After rebuilding the SQL image, the running container keeps the old image. To switch, stop the backend, run `docker rm -f hirdup-sql-sandbox`, and start the backend again. Its settings (small WAL, `temp_file_limit` 16 MB) are applied each time a backend process first uses it. |
| **First run fails right after a Docker restart** | Known flake: the very first container run after Docker Desktop restarts can fail (seen as `test_network_is_blocked` or `test_cpp_add_passes` failing, then passing alone). Warm up with one run per language before the demo. |
| **C++ (or Java) slow** | Compiles slow down when Docker is busy (image builds, test suites, many container starts). The compile limit is 10 s, then 5 s to run. If C++ is slow, wait for the pool to fill and for other Docker work to finish. Repeated C++ runs at a normal pace take about 1 s. |
| **"The code runner is busy. Try again in a moment."** | At most 2 runs go at once. Further runs queue, and after waiting 20 s for a slot they return `busy`. On Submit the hidden tests get 15 s. If they don't finish, they are stored as "not run" and run again when the report is generated, with a longer budget. Wait and press Run Code again. |
| **"The code runner did not answer in time."** on the first Run after a cold start | A run holds its slot while it starts a container when the pool has none idle for that language, and a start can take up to 60 s when Docker is busy (normally 1.5-3 s). Run Code gives up after 45 s in the browser. This only happens before the pool has warmed up or right after Docker restarts: warm up with one run per language before the demo, then press Run Code again. (Taking the container before the slot was considered and not done: it would let cold starts pile up past the 2-run limit.) |
| **Temp-file and disk limits** | Each run gets `/work` as a 64 MB tmpfs, 256 MB memory with no swap, 1 CPU and 64 processes, and its output is capped at 64 KB. The SQL server's data directory is a 320 MB tmpfs in a 640 MB container. Each SQL session may spill at most 16 MB of temp files (`temp_file_limit`), so two concurrent runs fit. Each test has a 3 s statement timeout and a 5 s run deadline. Results are capped at 1000 rows or 256 KB. A query that hits a limit fails that run with a clear message, and the server keeps running. |
| **Many stray containers** in `docker ps` | Pool containers from a backend that was killed instead of stopped. They sleep for 30 minutes and then remove themselves. Leave `hirdup-sql-sandbox` alone. |

## Checks before the demo

From `backend`:

```powershell
.\.venv\Scripts\python.exe -m pytest -q                                    # unit + API, no Docker
.\.venv\Scripts\python.exe scripts\verify_execution_specs.py --role backend # one role at a time
```

- `verify_execution_specs.py` runs every reference solution through the real runner.
  Run it once per role: `backend`, `frontend`, `full_stack`, `database`, `ai_ml`,
  `general` and `rag`.
- To run the Docker tests (`pytest -m docker`), run one file, or a few tests, at a
  time, and check `docker info` between runs.
  - `test_sql_server_is_restarted_after_it_vanishes` removes `hirdup-sql-sandbox`.
    Run it only when nothing else is using the SQL sandbox.
