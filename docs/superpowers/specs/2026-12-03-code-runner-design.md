# HirdUp code runner: design

3 December 2026. Status: approved by the owner on 3 December 2026. First of three functionality projects (code runner, then AI grading accuracy, then integrity and camera), agreed with the owner in that order.

## Intent

HirdUp is a final-year project graded on how well its core features work. The code runner is one of the three features the project lives on: a candidate's code must actually run, in the language they choose, against tests they cannot see, and that result must count in their score. Today it never runs in the demo (it is off by default, Python only, and only reachable from six disabled RAG questions), and test results never count directly.

The demo runs on the owner's Windows laptop (frontend, backend and sandbox local; database on Neon). Docker Desktop 28.4 with WSL2 is installed and running. The defense is more than six weeks away.

## Goals

- Candidates can write and run code in **Python, JavaScript, TypeScript, Java and C++** for every runnable coding question; questions tied to one language's library (NumPy, TypeScript generics, Promises) offer only the languages that make sense for them.
- **Every interview's coding question is runnable**, for every role: the coding slot only picks questions that have an execution spec, so every demo interview shows real execution.
- **Run** executes the visible example tests and shows per-test results. **Submit** runs the hidden tests on the server.
- **SQL** coding questions (database role) run for real against a small seeded database.
- Each coding question's score is **70% hidden-test pass rate, 30% AI judgement** of code quality and the approach note.
- The coding question's score makes up a **fixed 25% of the interview (AI test) score**; the other questions share the remaining 75% as today. With the Verified Score at 70% interview and 30% GPA, real code results are worth about 17.5% of it.
- Every question's tests are proven correct before the demo by running a reference solution in all supported languages.
- Running code is isolated well enough that the production guard can allow it: no network, capped resources, nothing persists.

## Non-goals

- React component questions are not executed. They stay AI-graded, clearly labelled as such in the UI (no Python tab, no Run button).
- No hosted sandbox. The hosted Vercel deployment keeps code running off and says so; the demo uses the local stack.
- No changes to AI grading of non-code questions, follow-ups, integrity or camera (later projects).
- No new question topics; existing coding questions get runnable specs, rewritten only where a question cannot be expressed as a testable function (see Question content).

## Anti-goals

- A run that hangs the interview, or a slow Docker cold start that makes the demo look broken.
- Hidden tests or reference solutions reachable from the browser (the API currently returns the full `scoring_rubric` to the client).
- A broken test that fails a correct candidate.
- Code that can reach the network, the host filesystem, other candidates' data, or keep running after the timeout.

## Constraints

- Backend: FastAPI in `backend/app`, Python 3.12 venv, settings in `backend/app/core/config.py`. Existing runner: `backend/app/services/code_execution_service.py` (Python subprocess plus AST denylist), route `POST /sessions/{id}/questions/{qid}/run-code` in `backend/app/api/routes/assessments.py`, run results cached by code SHA-256 in `assessment_service.py` and attached to the answer on submit.
- `RunCodeRequest.language` is restricted to `python` (`backend/app/schemas/assessment.py`); `AssessmentQuestionRead` returns `scoring_rubric`, `language`, `function_name`, `starter_code`, `execution_supported`, `execution_reason`.
- `code_runner_enabled` defaults to false and production startup refuses true (`config.py:137`). That guard exists because the old runner was not isolated.
- Question bank: `backend/data/question_bank/<role>.json`, 6 roles × 81 questions, 54 coding questions (9 per role) with `scoring_rubric.requires_code`. Seeded by `app/services/question_bank_seed.py`. Six RAG tasks already carry `execution.test_cases` (`{args, expected}`, entry `solve`).
- Frontend: interview screen `src/app/dashboard/student/interview/page.tsx` (code editor textarea, hard-coded `language: "python"`, `solution.py` tab, dead "Python 3" selector, console panel). The redesign kit and the protected-strings list in `docs/superpowers/specs/2026-12-03-apple-redesign-design.md` apply: keep `Run Code`, `Submit Answer`, the `Code answer editor` label and the existing tests passing.
- Windows host: the backend calls Docker through the `docker` CLI or the Docker SDK for Python; both must work with Docker Desktop's named pipe.

## Approaches considered

1. **HirdUp's own Docker runner (chosen).** The backend starts a disposable container per run from an official language image, locked down (no network, memory/CPU/pids caps, read-only root, non-root user, hard timeout), and removes it afterwards. Tests are language-neutral; a small harness per language feeds inputs and compares outputs. Predictable on Docker Desktop, nothing extra to install, easy to explain. Costs about 1-3 s per run.
2. **Piston.** One open-source service with many languages and fast runs, but its isolation needs a privileged container and kernel features that are unreliable under WSL2, and it is one more black box to start before the demo. Rejected by the owner.
3. **Judge0.** Heavy (Postgres, Redis, workers) and known to break on WSL2 cgroup v2. Dropped.

## Decisions made with the owner

- Demo runs on the laptop; hosted keeps running off.
- Languages: Python, JavaScript/TypeScript, Java, C++.
- Own Docker runner.
- Score per coding question: 70% hidden tests, 30% AI.
- The coding question is a fixed 25% of the interview score.
- SQL runs for real; React stays AI-graded and labelled.
- Make every role runnable: the runner supports class tests and a fake clock (see below); fetch, framework and crypto questions are rewritten as pure logic; the coding slot always picks a runnable question.

## Design

### Execution spec per question

Each runnable coding question gets an `execution` object, stored server-side and never returned to the browser in full:

```
execution:
  kind: "function" | "sql"
  # function questions
  function_name: "paginate"
  signature: { params: [{name, type}], returns: type }   # language-neutral types
  languages: ["python", "javascript", "typescript", "java", "cpp"]
  starter: { <language>: "<code>" }                       # generated from the signature
  examples: [ {name, args, expected} ]                    # visible to the candidate
  hidden:   [ {name, args, expected | raises} ]           # server only
  reference: { <language>: "<code>" }                     # server only, used to verify tests
  # sql questions
  schema_sql: "<CREATE TABLE ... ; INSERT ...>"
  examples / hidden: [ {name, expected_rows, order_matters} ]
  reference: { sql: "<query>" }
```

- **Type vocabulary** (so typed languages can read inputs): `int`, `float`, `string`, `bool`, `list<T>`, `map<string,T>`, `null`-able `T?`, and `object{field: T,...}` for record returns. A question that does not fit this vocabulary is rewritten to fit or marked AI-graded.
- **Test shapes beyond plain functions** (owner decision "make every role runnable"):
  - **Class tests:** a test is a sequence of steps, `[{call: "constructor"|"<method>", args, expected?}]`, run against a fresh instance (LRU cache, trie, token bucket, sliding-window rate limiter, circuit breaker).
  - **Fake clock:** timer and retry questions (debounce, retry with backoff, bounded concurrency) run against an injected clock and scheduler provided by the harness, so tests are deterministic and instant; the question states the clock interface the candidate uses.
  - **Passed-in functions:** a test can supply a scripted callback (for example "fails twice, then returns X") that the harness builds per language.
  - **Checker tests:** when several answers are correct (two-sum indices, topological order, ties in top-k), a test names a checker (`valid_two_sum`, `valid_topological_order`, `same_multiset`) implemented once in the harness instead of a single expected value.
  - **Object and tree inputs:** `object{...}` inputs and a `tree` type (level-order array with nulls) join the type vocabulary.
- **Comparison:** deep equality; floats within 1e-6; `raises: true` passes when the function throws/raises any error; maps compare unordered; lists ordered unless the test says `unordered: true`. SQL compares result rows, ordered only when `order_matters`.
- The API's question payload exposes `execution.kind`, `languages`, `function_name`, `starter`, and `examples` only. `hidden` and `reference` are stripped before serialisation (also from `scoring_rubric`).

### Sandbox

- One image per language, pulled ahead of time: Python 3.12 slim, Node 22 (TypeScript compiled with a pinned `typescript` or run via a type-stripping loader), Eclipse Temurin JDK 21, GCC 13, and an SQL image (choice in Left to the builder). A HirdUp-built image per language may bake in the harness and a small JSON library for Java and C++.
- Every run: `--network none`, memory cap (e.g. 256 MB), CPU cap, `--pids-limit`, read-only root with a small writable tmpfs for compiling, non-root user, no host mounts except the run's own files, wall-clock timeout (separate compile and run budgets), container removed afterwards even on timeout.
- Output is captured with a size cap. The harness prints one JSON result line per test; anything else the candidate prints goes to a separate, truncated "stdout" shown in the console.
- A small pool or warm-up keeps first-run latency acceptable (target: Python/JS under 2 s, Java/C++ under 4 s for a full test set). Concurrency is limited (e.g. 2 runs at once) with a queue.
- The backend checks Docker and the images at startup and reports runner status on `/health`; the UI shows "Code runner offline" instead of failing silently.
- The production guard changes from "refuse if runner enabled" to "refuse if runner enabled with the old subprocess backend". The subprocess runner is removed or kept only for tests.

### Run and submit flow

- **Run** (`run-code`): runs the candidate's code against `examples` only; returns per-test pass/fail with expected and actual values, compile errors and stdout.
- **Submit** (`submit_answer`): runs against `hidden` (plus examples) on the server, stores `{passed, total, per-test pass/fail, language, runtime_ms}` on the answer; hidden inputs and expected values are never returned. The candidate sees "Hidden tests: 7 of 9 passed" after submit only if the product shows per-question feedback today; otherwise it appears in the report.
- **Scoring:** the question score is `0.7 × (passed / total × 100) + 0.3 × AI score`, where the AI score is the existing per-question evaluation focused on quality, edge cases and the approach note. The AI prompt receives the test summary. A compile error counts as 0 passed. The report shows both parts.
- The existing run-result cache by code hash stays; it is keyed by language too.
- **Runner unavailable at submit** (Docker stopped, queue full, compile too slow, timer auto-submit): the answer is always accepted and the interview never blocks. The hidden-test result is stored as "not run" and retried when the report is generated; if it still cannot run, the question is scored on the AI part only and the report says "Tests could not be run". (Builder's-call settled during review.)
- **Weighting into the interview score:** the coding question's combined score is weighted to exactly 25% of the AI test score, replacing today's equal averaging (`aggregate_answer_scores` and the batch path that copies one score into all dimensions must both respect it). If an interview has no runnable coding answer (for example a legacy session), weighting falls back to today's behaviour.

### Interview screen

- Language picker (pill segmented control or select) listing the question's languages; switching loads that language's starter code (and keeps per-language drafts).
- Editor tab name follows the language (`solution.py`, `solution.js`, `solution.ts`, `Solution.java`, `solution.cpp`, `query.sql`).
- Console shows example results per test, compile errors, and stdout; after submit, the hidden-test summary.
- React questions: no language picker, no Run button, a short "Graded by the AI against the rubric" note.
- Editor basics from QA: Tab inserts indentation instead of leaving the editor, and the line-number gutter scrolls with the text. Whether to adopt a real code editor component (CodeMirror 6) for syntax highlighting is left to the builder; it is a new dependency and must not break the `Code answer editor` label.

### Question content

- All 64 coding questions are classified: the 54 in `backend/data/question_bank/*.json` plus the 10 hand-written ones in `app/services/question_bank_seed.py` (pseudocode tasks, a tag editor, a parallel loader, two SQL queries on HirdUp tables). Each becomes: function or class (runnable), SQL (runnable), or React/pseudocode (AI-graded, labelled "Graded by the AI against the rubric"). The six RAG tasks are migrated to the same spec. (The extra 10 were found during review; including them is the builder's-call default.)
- Questions that depend on fetch, a web framework (FastAPI, Next.js/Zod) or HMAC-SHA256 are rewritten as pure logic with the same skill at their core (for example "validate this parsed request body" instead of "write the FastAPI handler"; HMAC questions supply a provided `hmac_sha256` helper in every language).
- The coding slot in the interview plan only selects questions with an execution spec. Each role must end up with at least 6 runnable coding questions spread across difficulties, so selection stays varied.
- For each runnable question: signature, starter code per language, 2-3 visible examples, 6-10 hidden tests covering edge cases, and reference solutions in every language. Bulk drafting can be delegated (for example to the owner's agy/Gemini helper per their CLAUDE.md), but every spec is accepted only after its references pass all its tests in the sandbox.
- A verification command runs every question's references through the sandbox and fails on any mismatch; it runs in CI-like fashion before the demo.
- Question text that says "in Python or TypeScript" is reworded to be language-neutral.

## Verification

- Backend unit tests for spec parsing, comparison rules, hidden-field stripping, score combination, timeouts, compile errors, and sandbox limits (network blocked, memory cap kills, infinite loop times out, fork bomb contained, filesystem writes outside tmpfs fail).
- The reference-verification command passes for all runnable questions in all languages.
- UI tests (offline harness + backend run): language picker, Run shows example results, Submit stores hidden results, React questions show no Run button, runner-offline message.
- A timed demo rehearsal: cold start to first result, and a full interview with one coding question per language.

## Left to the builder

- Docker SDK vs CLI, image names and versions, pool/warm-up strategy, exact resource caps within the targets above.
- SQL engine for runs (SQLite in the Python image vs a Postgres container with per-run schemas), as long as each run is isolated, finishes within the targets, and the bank's SQL questions behave as written.
- Harness implementation per language, including the JSON library for Java and C++.
- Whether to adopt CodeMirror 6.
- Where execution specs live (inside the question bank JSON or a sibling file per role) and the DB representation, as long as hidden fields never reach the client.
