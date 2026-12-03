# HirdUp Code Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Candidates' code runs for real in Python, JavaScript, TypeScript, Java, C++ and SQL inside locked Docker containers, hidden tests decide 70% of each coding question, and the coding question is 25% of the interview score.

**Architecture:** A `sandbox` package in the backend parses per-question execution specs, runs candidate code in a fresh `--network none` container per run through a small per-language harness, and compares results. Specs live as one JSON file per question under `backend/data/execution/` and are merged into `QuestionBank.scoring_rubric["execution"]` at seed time (already stripped from the client by `sanitized_scoring_rubric`). The interview screen gains a language picker and per-language starter code; scoring and question selection learn about runnable coding questions.

**Tech Stack:** FastAPI, SQLAlchemy, pytest, Docker Desktop 28 (WSL2) via the `docker` CLI, official images (python:3.12-slim, node:22-slim, eclipse-temurin:21-jdk, gcc:13, postgres:16-alpine), Next.js 16 / React 19, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-code-runner-design.md` (approved).

## Global Constraints

- Languages: `python`, `javascript`, `typescript`, `java`, `cpp`, plus `sql` for SQL questions. Language ids are exactly these strings everywhere (API, specs, UI).
- Every run: `--network none`, `--memory 256m --memory-swap 256m`, `--cpus 1`, `--pids-limit 64`, `--read-only`, `--tmpfs /work:rw,size=64m,exec`, `--user 1000:1000`, `--security-opt no-new-privileges`, `--cap-drop ALL`, container removed on every exit path. Wall clock: compile 10 s, run 5 s per test set.
- Latency targets for a full example run: Python/JavaScript/TypeScript under 2 s, Java/C++ under 4 s, after warm-up.
- At most 2 concurrent runs; further runs queue. A run waiting more than 20 s fails with status `busy`.
- Hidden tests and reference solutions never leave the server. `sanitized_scoring_rubric` keeps stripping `execution`; the public question payload exposes only `kind`, `languages`, `function_name`, `starter_by_language`, `examples`.
- Question score for a runnable coding question: `round(0.7 * passed / total * 100 + 0.3 * ai_score)`; compile error counts as 0 passed; tests not run means AI part only.
- The coding question's combined score is exactly 25% of `ai_test_score`; the rest keeps today's formula over the other answers.
- Every role ends with at least 6 runnable coding questions across difficulties; the coding slot only picks runnable questions.
- React and pseudocode questions stay AI-graded and the UI says "Graded by the AI against the rubric".
- Keep protected UI strings from `docs/superpowers/specs/2026-12-03-apple-redesign-design.md`: `Run Code`, `Submit Answer`, `Finish Assessment`, `Save Draft`, label `Code answer editor`, textarea placeholders beginning `Write your answer here` and `Briefly explain your approach`.
- The editor stays a `<textarea>` (no CodeMirror): e2e and QA scripts `.fill()` it by label.
- Docker-dependent tests carry `@pytest.mark.docker` and are excluded by default like `postgres`; run them with `pytest -m docker`.
- Commit after each task on `phase-10-docs`; never push.

## Review Focus

1. **Docker not running during the demo:** the backend starts, `/health` reports the runner offline, Run shows "Code runner offline", and Submit still saves the answer with tests "not run". Test in Task 6.
2. **Candidate code that misbehaves** (infinite loop, fork bomb, huge output, writes outside /work, tries the network, prints junk before results): the run ends within limits, other runs are unaffected, and the result is a clear failure, not a crash. Tests in Tasks 2 and 3.
3. **Hidden tests leaking:** no API response for a candidate (question payload, run-code, submit, session detail, report) contains hidden inputs, expected values or reference code. Test in Task 6.
4. **Switching language mid-question:** drafts per language survive switching, and submit runs the language currently shown. Test in Task 11.
5. **Correct but differently-shaped answers** (float rounding, map key order, multiple valid answers, SQL row order): they pass. Tests in Tasks 1 and 4.

---

### Task 1: Execution spec and comparison

**Files:**
- Create: `backend/app/services/sandbox/__init__.py`, `backend/app/services/sandbox/spec.py`, `backend/app/services/sandbox/compare.py`
- Modify: `backend/pyproject.toml` (add `docker` marker; `addopts` excludes `docker`)
- Test: `backend/tests/test_sandbox_spec.py`

**Interfaces:**
- Produces in `spec.py`:
  - `Language = Literal["python","javascript","typescript","java","cpp","sql"]`, `RUNNABLE_KINDS = {"function","class","sql"}`
  - `@dataclass ExecutionSpec(kind, function_name, signature, languages, starter, examples, hidden, reference, schema_sql, class_name, methods)`
  - `parse_execution_spec(data: dict) -> ExecutionSpec` (raises `SpecError` with a readable message)
  - `public_view(spec: ExecutionSpec) -> dict` returning only `kind`, `languages`, `function_name`, `class_name`, `starter_by_language`, `examples`
  - Type grammar strings: `int`, `float`, `string`, `bool`, `T?`, `list<T>`, `map<string,T>`, `object{a:T,b:U}`, `tree` (level-order list with nulls)
- Produces in `compare.py`:
  - `values_equal(actual, expected, *, unordered: bool = False, tol: float = 1e-6) -> bool`
  - `CHECKERS: dict[str, Callable[[args, actual], bool]]` with `valid_two_sum`, `valid_topological_order`, `same_multiset`
  - `rows_equal(actual_rows, expected_rows, *, order_matters: bool) -> bool`

- [ ] **Step 1: Write failing tests** in `test_sandbox_spec.py`:
  - `test_parse_function_spec_round_trip` (a paginate spec parses; `public_view` has no `hidden` or `reference` keys)
  - `test_parse_rejects_unknown_type` (`list<widget>` raises `SpecError` mentioning `widget`)
  - `test_floats_within_tolerance` (`values_equal(0.1+0.2, 0.3)` is True; `values_equal(0.31, 0.3)` False)
  - `test_maps_ignore_key_order`, `test_lists_ordered_unless_unordered`
  - `test_checker_two_sum_accepts_any_valid_pair` (`[1,2]` and `[2,1]` both valid for `nums=[3,2,4],target=6`)
  - `test_checker_topological_order` (any order respecting edges passes; one violating an edge fails)
  - `test_rows_equal_respects_order_flag`
- [ ] **Step 2: Run** `pytest tests/test_sandbox_spec.py -v` → FAIL (module not found).
- [ ] **Step 3: Implement** `spec.py` and `compare.py` per the interfaces; add the `docker` marker to `pyproject.toml`.
- [ ] **Step 4: Run** `pytest tests/test_sandbox_spec.py -v` → PASS; `pytest -q` → previous suite still green.
- [ ] **Step 5: Commit** `feat(sandbox): execution spec model and result comparison`.

### Task 2: Docker runner and Python/JavaScript/TypeScript harnesses

**Files:**
- Create: `backend/sandbox/images/{python,node}/Dockerfile`, `backend/sandbox/harness/python_harness.py`, `backend/sandbox/harness/js_harness.mjs`, `backend/scripts/build_sandbox_images.py`
- Create: `backend/app/services/sandbox/docker_runner.py`, `backend/app/services/sandbox/executor.py`
- Test: `backend/tests/test_sandbox_docker.py` (all `@pytest.mark.docker`)

**Interfaces:**
- Produces in `docker_runner.py`:
  - `IMAGES: dict[Language, str]` = `hirdup-runner-python:1`, `hirdup-runner-node:1`, `hirdup-runner-java:1`, `hirdup-runner-cpp:1`
  - `@dataclass ContainerResult(exit_code: int, stdout: str, stderr: str, timed_out: bool, duration_ms: int)`
  - `run_container(language: Language, files: dict[str, str], command: list[str], *, timeout_s: float) -> ContainerResult` — writes files into a temp dir, copies them in (`docker cp` or a read-only bind of that temp dir to `/src`), runs with the Global Constraints flags, kills and removes on timeout, caps stdout/stderr at 64 KB each.
  - `runner_status() -> dict` → `{"status": "ready"|"offline", "languages": [...], "missing_images": [...]}` (cached 30 s)
  - `RUN_SEMAPHORE` limiting concurrency to 2 with a 20 s acquire timeout.
- Produces in `executor.py`:
  - `run_tests(spec: ExecutionSpec, language: Language, code: str, tests: list[dict]) -> RunCodeResponse` (existing schema in `app/schemas/assessment.py`), statuses `passed | failed | compile_error | timeout | busy | offline | error`.
  - Harness protocol: the harness reads `{"function": ..., "signature": ..., "tests": [...]}` from `/src/tests.json`, runs each test, prints one line `@@RESULT@@ {"name", "ok", "value"|"error", "stdout"}` per test; everything else is candidate stdout.
- TypeScript runs on Node 22 with `--experimental-strip-types` (types stripped, no separate compile).

- [ ] **Step 1: Write failing tests** (`test_sandbox_docker.py`):
  - `test_python_add_passes` / `test_javascript_add_passes` / `test_typescript_add_passes` (`add(a:int,b:int)->int`, two tests, status `passed`, `passed_count == 2`)
  - `test_wrong_answer_fails_with_actual_value`
  - `test_syntax_error_is_compile_error`
  - `test_infinite_loop_times_out_within_7s` (status `timeout`, wall time < 7 s)
  - `test_network_is_blocked` (code tries `urllib.request.urlopen("http://example.com")`; the test fails with an error, never hangs)
  - `test_memory_cap` (allocating 1 GB ends the run, status `failed` or `error`, not a host crash)
  - `test_fork_bomb_contained` (status not `passed`; a following normal run still passes)
  - `test_write_outside_work_fails`
  - `test_junk_stdout_does_not_break_parsing` (code prints `@@` lines and 100 KB of text; result still parsed, stdout truncated)
  - `test_container_removed_after_run` (`docker ps -a --filter label=hirdup-runner` empty after the run)
- [ ] **Step 2: Run** `pytest -m docker tests/test_sandbox_docker.py -v` → FAIL.
- [ ] **Step 3: Implement** images, harnesses, `docker_runner.py`, `executor.py`; `scripts/build_sandbox_images.py` builds all images idempotently. Label every container `hirdup-runner=1`.
- [ ] **Step 4: Run** `python scripts/build_sandbox_images.py` then `pytest -m docker tests/test_sandbox_docker.py -v` → PASS. Record cold and warm timings for each language in the commit message.
- [ ] **Step 5: Commit** `feat(sandbox): locked docker runner with python, javascript and typescript`.

### Task 3: Java and C++ harnesses

**Files:**
- Create: `backend/sandbox/images/{java,cpp}/Dockerfile`, `backend/sandbox/harness/Harness.java` (+ a minimal JSON reader/writer in the same file), `backend/sandbox/harness/harness.cpp` (nlohmann/json single header vendored at `backend/sandbox/harness/vendor/json.hpp`, MIT licence file kept)
- Modify: `backend/app/services/sandbox/executor.py` (codegen of typed argument decoding from `signature`)
- Test: `backend/tests/test_sandbox_docker.py`

**Interfaces:**
- Consumes `run_container`, `run_tests`, the harness protocol from Task 2.
- Produces: `generate_call_adapter(language: Literal["java","cpp"], signature: dict, function_name: str) -> str` mapping the Task 1 type grammar to `int/long`, `double`, `String/std::string`, `boolean/bool`, `List<T>/std::vector<T>`, `Map<String,T>/std::map<std::string,T>`, `Optional`/`std::optional`, records for `object{...}`.

- [ ] **Step 1: Write failing tests:** `test_java_add_passes`, `test_cpp_add_passes`, `test_java_list_and_map_types` (function taking `list<int>` and returning `map<string,int>`), `test_cpp_object_return` (returns `object{items:list<int>,total:int}`), `test_java_compile_error`, `test_cpp_compile_error`, `test_java_runs_under_4s_warm`, `test_cpp_runs_under_4s_warm`.
- [ ] **Step 2: Run** `pytest -m docker -k "java or cpp" -v` → FAIL.
- [ ] **Step 3: Implement** images, harnesses and `generate_call_adapter`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(sandbox): java and c++ harnesses with typed inputs`.

### Task 4: Class tests, fake clock, callbacks and checkers

**Files:**
- Modify: all four harnesses, `executor.py`, `spec.py`
- Test: `backend/tests/test_sandbox_docker.py`

**Interfaces:**
- Class test shape: `{"name", "steps": [{"call": "constructor"|"<method>", "args": [...], "expected"?: value}]}` against `spec.class_name` with `spec.methods: {name: {params, returns}}`.
- Fake clock: the harness provides `clock` with `now() -> float` (seconds) and `sleep(seconds)` / `set_timeout(fn, ms)` that advance virtual time; tests may include `{"advance": seconds}` steps. The question text names this interface; starter code shows it in each language.
- Callbacks: a test arg `{"$callback": "fails_then", "fail_times": 2, "returns": X}` is built by the harness into a language-native function.
- Checkers: a test with `"check": "<name>"` uses `CHECKERS[name]` (Task 1) on the server instead of `values_equal`.

- [ ] **Step 1: Write failing tests:** `test_lru_cache_class_all_languages` (parametrised over the 5 function languages, reference LRU implementations), `test_debounce_with_fake_clock` (Python and TypeScript), `test_retry_with_callback_fails_then_succeeds` (Python and Java), `test_two_sum_checker_accepts_either_order`.
- [ ] **Step 2: Run** `pytest -m docker -k "lru or debounce or retry or checker" -v` → FAIL.
- [ ] **Step 3: Implement** in harnesses and executor.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(sandbox): class, clock, callback and checker tests`.

### Task 5: SQL runner

**Files:**
- Create: `backend/sandbox/images/sql/Dockerfile` (postgres:16-alpine), `backend/app/services/sandbox/sql_runner.py`
- Modify: `executor.py` (route `kind == "sql"`), `docker_runner.py` (`runner_status` includes SQL)
- Test: `backend/tests/test_sandbox_docker.py`

**Interfaces:**
- One long-lived container `hirdup-sql-sandbox` (`--network none`, same caps except pids 128 and memory 512m), started on demand by `ensure_sql_sandbox()`; each run executes through `docker exec -i hirdup-sql-sandbox psql` in a fresh database `run_<uuid>` created from `spec.schema_sql`, as a non-superuser role, with `statement_timeout = 3000`, then the database is dropped.
- `run_sql_tests(spec, query: str, tests) -> RunCodeResponse`; each test may override seed rows via `"seed_sql"`; comparison via `rows_equal`.

- [ ] **Step 1: Write failing tests:** `test_sql_select_passes`, `test_sql_wrong_rows_fail`, `test_sql_order_matters_flag`, `test_sql_statement_timeout` (`SELECT pg_sleep(10)` → `timeout` within 5 s), `test_sql_cannot_touch_other_run` (a query naming another run's database fails), `test_sql_database_dropped_after_run`.
- [ ] **Step 2: Run** `pytest -m docker -k sql -v` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(sandbox): isolated postgres runner for sql questions`.

### Task 6: API, settings, health and submit integration

**Files:**
- Modify: `backend/app/core/config.py` (replace the `code_runner_enabled` production refusal with `code_runner_backend: Literal["docker","off"] = "docker"`; production refuses only unknown backends), `backend/app/api/routes/health.py`, `backend/app/api/routes/assessments.py`, `backend/app/schemas/assessment.py`, `backend/app/services/code_execution_service.py` (becomes a thin adapter over `sandbox.executor`; the subprocess runner and AST denylist are deleted), `backend/app/services/assessment_service.py` (`record_server_run_result`, `submit_answer`), `backend/app/services/evaluation_service.py` (report generation retries tests marked not run)
- Test: `backend/tests/test_code_execution.py` (rewritten), `backend/tests/test_code_runner_api.py`

**Interfaces:**
- `RunCodeRequest.language` pattern `^(python|javascript|typescript|java|cpp|sql)$`; `SubmitAnswerRequest` gains `language: str | None`.
- `AssessmentQuestionRead` gains `execution_kind: str | None`, `languages: list[str]`, `starter_by_language: dict[str, str]`, `examples: list[dict]`; keeps `language` (first language) and `starter_code` for compatibility.
- `/health` returns `{"status","database","code_runner": "ready"|"offline"}`.
- On submit for a runnable question: run hidden + example tests synchronously (budget 15 s); store in `answer.answer_metadata["hidden_tests"] = {"status": "passed"|"failed"|"compile_error"|"not_run", "passed", "total", "language", "runtime_ms"}` with per-test pass/fail only. Runner offline, busy or over budget → `status: "not_run"`; submit still succeeds.
- Report generation: any `not_run` result is retried once; if still not run, the question is scored AI-only and the report lists "Tests could not be run".
- `record_server_run_result` keys runs by `(question_id, language, code_sha256)`.

- [ ] **Step 1: Write failing tests** (`test_code_runner_api.py`; Docker calls patched with a fake executor except where marked):
  - `test_question_payload_has_no_hidden_or_reference` (serialised session detail and current-question JSON contain none of the hidden test names, expected values or reference strings of the fixture spec) — Review Focus 3
  - `test_report_payload_has_no_hidden_inputs` — Review Focus 3
  - `test_run_code_accepts_each_language`
  - `test_run_code_reports_offline_when_docker_down` and `test_health_reports_runner_offline` — Review Focus 1
  - `test_submit_succeeds_with_tests_not_run_when_runner_offline` — Review Focus 1
  - `test_report_retries_not_run_then_scores_ai_only`
  - `test_submit_records_hidden_results` (`@pytest.mark.docker`, real run)
  - `test_production_allows_docker_runner` (settings with `app_env=production` and `code_runner_backend=docker` load)
- [ ] **Step 2: Run** `pytest tests/test_code_runner_api.py tests/test_code_execution.py -v` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pytest -q` and `pytest -m docker -q` → PASS.
- [ ] **Step 5: Commit** `feat(runner): wire docker runner into run, submit, health and reports`.

### Task 7: Coding score and 25% weighting

**Files:**
- Modify: `backend/app/services/scoring_service.py` (`aggregate_answer_scores`), `backend/app/services/evaluation_service.py` (batch path that copies one score into all dimensions; question-wise table)
- Test: `backend/tests/test_coding_score.py`

**Interfaces:**
- `combined_coding_score(hidden: dict | None, ai_score: int) -> int` = `round(0.7 * passed/total*100 + 0.3 * ai_score)`; `ai_score` when `hidden` is None or `status == "not_run"`; `0.3 * ai_score` when `compile_error`.
- `aggregate_answer_scores` result gains `coding_score: int | None`; when a runnable coding answer exists, `ai_test_score = round(0.75 * <today's formula over the other answers> + 0.25 * coding_score)`, else today's formula unchanged.
- Report question rows for coding questions show `tests_passed`, `tests_total`, `ai_part`, `combined`.

- [ ] **Step 1: Write failing tests:** `test_all_tests_pass_and_ai_80_gives_94`, `test_no_tests_pass_caps_at_30_percent_of_ai`, `test_compile_error_scores_ai_part_only_times_point_three`, `test_not_run_uses_ai_score`, `test_coding_is_exactly_quarter_of_ai_test_score` (other answers average 60, coding 100 → `ai_test_score == 70`), `test_no_coding_answer_keeps_old_formula`, `test_batch_mode_respects_weighting`.
- [ ] **Step 2: Run** `pytest tests/test_coding_score.py -v` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pytest -q` → PASS (update `test_verified_score_gpa.py` expectations only where a fixture includes a runnable coding answer, and say so in the commit).
- [ ] **Step 5: Commit** `feat(scoring): hidden tests weigh 70% of coding, coding weighs 25% of interview`.

### Task 8: Spec loading, verification command and question selection

**Files:**
- Create: `backend/data/execution/README.md` (format, one file per question: `backend/data/execution/<role>/<question_id>.json`), `backend/scripts/verify_execution_specs.py`
- Modify: `backend/app/services/question_bank_seed.py` (merge each spec into `scoring_rubric["execution"]` with `execution_supported: true`; re-seeding updates existing rows' rubric), `backend/app/services/assessment_service.py` (`choose_best_question` for `required_bucket == "coding"` only considers questions whose spec `kind` is runnable; falls back to today's behaviour only if a role has none)
- Test: `backend/tests/test_execution_specs.py`

**Interfaces:**
- `python scripts/verify_execution_specs.py [--role R] [--question ID]` parses every spec, runs every reference in every listed language against examples + hidden tests through `run_tests`, prints one line per question/language, exits non-zero on any failure.
- `runnable_coding_counts() -> dict[role, dict[difficulty, int]]` in `question_bank_seed.py`.

- [ ] **Step 1: Write failing tests:** `test_seed_merges_execution_spec`, `test_coding_slot_picks_runnable_question` (seed one runnable and one non-runnable coding question for a role; 20 seeds always pick the runnable one), `test_every_role_has_six_runnable_coding_questions` (reads the real data; fails until Tasks 9–10 add content — mark it `xfail(strict=True)` until Task 10 removes the marker).
- [ ] **Step 2: Run** `pytest tests/test_execution_specs.py -v` → FAIL for the first two.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → first two PASS, the third XFAIL.
- [ ] **Step 5: Commit** `feat(bank): load execution specs, verify command, runnable coding slot`.

### Task 9: Content — backend, general and ai_ml roles

**Files:**
- Create: `backend/data/execution/{backend,general,ai_ml}/*.json`
- Modify: `backend/data/question_bank/{backend,general,ai_ml}.json` (question text made language-neutral; fetch/framework/HMAC questions rewritten as pure logic per spec "Question content")

- [ ] **Step 1:** Classify each of the 27 coding questions (function, class, clock, callback, SQL, AI-graded) in `backend/data/execution/CLASSIFICATION.md`, with the rewrite note where the text changes.
- [ ] **Step 2:** Write specs: signature, starter per language, 2–3 examples, 6–10 hidden tests covering edge cases, references in every listed language. NumPy-style ai_ml questions may list `python` only. Bulk drafting may use the owner's `agy` helper (`bash ~/.claude/scripts/agy.sh -d D:/fyp-frontend/backend "<prompt>"`); review every file before accepting.
- [ ] **Step 3: Run** `python scripts/verify_execution_specs.py --role backend` (and `general`, `ai_ml`) → every line `ok`.
- [ ] **Step 4: Commit** `content(bank): runnable specs for backend, general and ai_ml coding questions`.

### Task 10: Content — frontend, full_stack, database, seed and RAG questions

**Files:**
- Create: `backend/data/execution/{frontend,full_stack,database,seed,rag}/*.json`
- Modify: `backend/data/question_bank/{frontend,full_stack,database}.json`, `backend/app/services/question_bank_seed.py` (10 hand-written coding questions: classify, spec or label AI-graded), `backend/app/services/assessment_service.py:125-135` (RAG `test_cases` migrated to the spec format)

- [ ] **Step 1:** Classify the remaining coding questions in `CLASSIFICATION.md`; frontend gets at least 6 runnable (timer, reducer, debounce, data-shaping questions as functions/classes with the fake clock; React components stay AI-graded).
- [ ] **Step 2:** Write specs; SQL specs include `schema_sql` with seed rows and `expected_rows`.
- [ ] **Step 3: Run** `python scripts/verify_execution_specs.py` (all roles) → every line `ok`; remove the `xfail` from `test_every_role_has_six_runnable_coding_questions`; `pytest tests/test_execution_specs.py -v` → PASS.
- [ ] **Step 4: Commit** `content(bank): runnable specs for frontend, full_stack, database, seed and rag questions`.

### Task 11: Interview screen

**Files:**
- Modify: `src/app/dashboard/student/interview/page.tsx`, `src/lib/api/assessment-service.ts` and `src/lib/api/types.ts` (new question fields, `language` on run and submit)
- Test: `e2e/ui/code-runner.spec.ts` (backend + Docker required; skips otherwise via `backendAvailable()` plus a `/health` `code_runner === "ready"` check)

**Interfaces:**
- Consumes the Task 6 question fields and endpoints.
- UI: language picker as `SegmentedControl` (`ariaLabel="Language"`) listing `languages`; drafts kept per language in component state and in `localStorage` key `hirdup:draft:<sessionId>:<questionId>:<language>`; editor tab label from a map (`solution.py`, `solution.js`, `solution.ts`, `Solution.java`, `solution.cpp`, `query.sql`); Tab key inserts two spaces (Shift+Tab outdents) inside the editor; the line-number gutter is `aria-hidden` and scrolls with the textarea; console shows example results, compile errors and stdout; after submit, "Hidden tests: P of T passed" or "Tests could not be run". React/pseudocode questions: no picker, no `Run Code`, note "Graded by the AI against the rubric". Runner offline: `Run Code` disabled with "Code runner offline".

- [ ] **Step 1: Write failing tests** (`code-runner.spec.ts`): `language picker lists languages`, `switching language keeps each draft` (type in Python, switch to Java and back, Python text intact — Review Focus 4), `run shows example results`, `submit stores hidden summary`, `ai graded question shows no run button`, `tab key indents inside editor`, `runner offline disables run` (stop nothing; mock by routing `/health` and run-code to an offline response with `page.route`).
- [ ] **Step 2: Run** with the backend and Docker up: `npx playwright test -c playwright.ui.config.ts code-runner` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the spec and the full UI suite → PASS; `npx tsc --noEmit` and `npx eslint src` clean.
- [ ] **Step 5: Commit** `feat(interview): language picker, per-language drafts and real test results`.

### Task 12: Demo readiness

**Files:**
- Create: `docs/RUNNER.md` (start order, image build, health check, troubleshooting)
- Modify: `README.md` (one section pointing to `docs/RUNNER.md`)

- [ ] **Step 1:** From a cold Docker start, run `python scripts/build_sandbox_images.py`, start the backend, and time first Run per language; all within the Global Constraints targets after warm-up. Record numbers in `docs/RUNNER.md`.
- [ ] **Step 2:** Rehearse one full interview per role on the local stack (backend on the QA database, owner's OK already given on 3 December 2026); each interview's coding question runs and contributes 25%.
- [ ] **Step 3:** Run everything: `pytest -q`, `pytest -m docker -q`, `python scripts/verify_execution_specs.py`, the UI suite and the backend e2e suite. All green.
- [ ] **Step 4: Commit** `docs(runner): demo runbook and timings`.
