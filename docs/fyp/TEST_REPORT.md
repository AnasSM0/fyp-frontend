# HirdUp: Test Report

Project: HirdUp, an AI-Driven Reverse Talent Marketplace (called SkillBid in the March 2026 defense deck)
Team: Anas Shah Muhammad (backend and database), Muhammad Basir Aftab (AI logic and assessment), Kajal Kelash Parwani (UI/UX and documentation)
Supervisor: Miss Syeda Aimen Naeem, Mohammad Ali Jinnah University (MAJU), BS Computer Science
Code state: branch `phase-10-docs` of the repository (stacked phase branches 0 to 9, see `docs/AUDIT_REPORT.md`)
Report date: 3 December 2026

## 1. Purpose and scope

This report records what was tested, how, and what the results were. It also lists, in Section 9, what has **not** been verified. The goal is that every claim made in the thesis and in the defense can be traced to a test file, a script or a measurement listed here.

All automated tests described here run against the code in the repository with the AI provider replaced by a deterministic stub, unless the lane is explicitly marked as using a real embedding model. The live DeepSeek results are reported separately in the section "Live AI run (3 December 2026)".

## 2. Test strategy

| Layer | Tool | What it proves | Database | AI |
| --- | --- | --- | --- | --- |
| Unit and API tests (default lane) | pytest with FastAPI `TestClient` | Business rules, authorization, scoring, state machines, validation | SQLite (in-memory fixtures in `backend/tests/conftest.py`) | Stub provider; scripted fake providers for failure cases |
| PostgreSQL lane | `pytest -m postgres` | Alembic migrations reach head on a fresh pgvector database; pgvector `<=>` search; constraints that SQLite does not enforce | Docker PostgreSQL with the `vector` extension | Stub |
| Real-model lane | `pytest -m slow` | The local BAAI/bge-small-en-v1.5 model ranks a paraphrased job description correctly | none | Real local embedding model (fastembed, ONNX) |
| API smoke script | `backend/scripts/smoke_e2e.py` | The whole marketplace flow over HTTP against a running backend, with per-step latency | Live PostgreSQL | Stub (a live run needs `DEEPSEEK_API_KEY`) |
| Browser end-to-end | Playwright (`e2e/`, config in `playwright.config.ts`) | The flow through the real Next.js UI against the real backend | Live PostgreSQL | Stub |

Configuration. `backend/pyproject.toml` sets `addopts = "-m 'not postgres and not slow'"`, so a plain `pytest` run executes only the default lane. The PostgreSQL lane and the real-model lane are opt-in because they need Docker or a model download (about 67 MB on first use).

Design choices:

- SQLite for the default lane keeps the suite fast and runnable on any laptop. Behaviour that differs between SQLite and PostgreSQL (vector search, deferred unique constraints, migrations) is covered separately in the PostgreSQL lane.
- The AI stub is deterministic, so scoring and report assertions are exact. Failure handling (timeouts, 429 responses, malformed JSON, provider cooldown) is tested with scripted fake providers.
- The semantic search tests that run on SQLite use a deterministic 384-dimension "topic" embedding provider defined inside `test_semantic_matching_v2.py`. It exercises the real ranking, calibration and pgvector code paths without needing the model. The real model is checked once, in the `slow` lane.

## 3. Test files and coverage

Counts are the number of `def test_` functions in each file, counted directly from the source. Parametrised tests run several cases per function, which is why the number of executed tests (Section 4) is larger than the function count of the default lane.

| File | Tests | What it covers |
| --- | ---: | --- |
| `test_phase1.py` | 12 | Health check, Neon URL normalisation, signup/login, duplicate email, token validation, role-based access, demo login, idempotent demo seeding |
| `test_assessments.py` | 17 | Question bank seeding, profile-aware session start, MCQ option shuffling with hidden answer key, answer submission order, duplicate and wrong-question rejection, frozen question list, no repeat questions on retake |
| `test_assessment_evidence.py` | 7 | Skill tags with evidence question IDs, server-side integrity evidence (fast answers, copied answers across candidates, AI phrasing, paste-heavy), client severity ignored, shingle similarity |
| `test_adaptive_interview.py` | 9 | Follow-up inserted directly after its parent question, no follow-up on a follow-up, provider failure never blocks the interview, `FOLLOW_UP_MODE=off`, heuristic decider, decider selection, LangChain structured output (mocked), unique-order shift on PostgreSQL, follow-up answers included in the report |
| `test_evaluations.py` | 54 | Report generation and idempotency, regeneration, score caps for "I don't know", short, generic answers, system-design answers without trade-offs, batch evaluation, JSON repair, call budgets, provider fallback rules, frozen-session-question enforcement, stub blocked when real AI is required, generation lock |
| `test_verified_score_gpa.py` | 6 | GPA and scale required before assessment, GPA bounds against scale, exact 70/30 formula with `score_version`, re-scoring existing reports when GPA changes, report generation refused when GPA removed |
| `test_integrity.py` | 8 | Browser integrity events: ownership, role blocking, batch de-duplication, validation, completed sessions closed, clean summary, penalty from repeated high-severity events, real integrity score in the report |
| `test_question_bank_v2.py` | 4 | Bank files are valid JSON records, size and role/difficulty coverage (486 generated plus 48 curated questions), generated questions marked unreviewed, retake receives new questions |
| `test_code_execution.py` | 8 | Python test runner: correct and wrong solutions, syntax and runtime errors, timeout on infinite loop, dangerous import rejected, non-owner blocked, private test cases hidden from the candidate |
| `test_security_hardening.py` | 10 | Code-runner escape routes (parametrised), safe code still allowed, child process environment drops secrets, runner off by default, demo login 404 when disabled, production startup guards (parametrised), profile save keeps published state, client cannot choose the AI provider in production |
| `test_rate_limit.py` | 1 | Auth limit of 30 requests per minute per client, then 429 with `Retry-After`; other routes and other clients unaffected |
| `test_semantic.py` | 7 | Stub embeddings and embedding text, rebuild and visibility gate, unpublished and invisible profiles excluded, filters and search history, text fallback, publish creates embedding, demo seed idempotent |
| `test_semantic_matching_v2.py` | 7 (6 default, 1 slow) | Calibrated similarity percentage, pgvector column width check, stub embeddings report keyword mode, vector mode ranks by meaning, embedding text excludes the candidate name, real-model paraphrase ranking (`slow`) |
| `test_postgres_lane.py` | 2 (postgres) | Migrations reach head with the `vector` extension, profile round trip including `gpa_scale` on PostgreSQL |
| `test_recruiter_marketplace.py` | 5 | Dashboard counts, search returns only published and visible profiles, profile access rules, per-recruiter shortlist, duplicate and active invites |
| `test_marketplace.py` | 6 | Saved candidates (idempotent, role-restricted), invites (duplicate normalisation, withdraw rules), candidate decline and access control, activity events scoped to the user |
| `test_marketplace_bids.py` | 6 | Bid terms (salary range, perks) reach the candidate, accept/decline/withdraw rules with notifications, interview confirmation, reputation and reviews, anonymous profile revealed only to the bidding recruiter, notification read state and ownership |
| `test_leaderboard.py` | 4 | Global and domain ranking with deterministic tie-breaks, pagination, rank moves when scores change, recruiter-only access |
| `test_recommendations.py` | 4 | Unpersonalised feed by verified score, saved searches and their CRUD, hiring preferences and minimum score, recent searches personalise and contacted candidates drop out |
| `test_recruiter_evidence.py` | 3 | Only server runs of submitted code count as verified, communication analysis signals, recruiter transcript and analytics |
| `test_report_generation_jobs.py` | 7 | Submit returns "generating", background task marks ready or failed, no duplicate job on repeat submit, retry reuses the same questions and answers |
| `test_redis_operational_layer.py` | 8 | Optional Redis locks and provider cooldown, in-memory fallback when Redis is unavailable, lock release on success and failure |
| `test_onboarding_ai.py` | 14 | Onboarding chat access control, input validation, JSON repair, safe defaults, timeouts, provider health, no invented facts, no key exposure |
| `test_resume_onboarding.py` | 13 | Deterministic resume field extraction, PDF/DOCX handling, size and type limits, sanitising polluted fields, partial profile on failure |
| `test_rag_dataset.py` | 12 | RAG dataset loading and validation rules, unique IDs, embedding text generation |
| `test_rag_ingestion.py` | 8 | Dataset import into the database, idempotency, content-hash update, rollback on invalid data, summary counts |
| `test_rag_retrieval.py` | 9 | Relevant retrieval, source-type filter, inactive documents excluded, text fallback, dimension mismatch fallback, diversity limit, CLI |
| `test_rag_assessment_integration.py` | 13 | RAG-selected questions, role and difficulty plans, threshold retry, fallbacks to the question bank, stable refresh, no duplicate questions |
| `test_rag_evaluation_integration.py` | 7 | Rubric metadata stored with the report, retrieval failure handling, compact rubric context in prompts |
| `test_deepseek_provider.py` | 11 | DeepSeek request format and headers, audit logging, missing key, 429 handling, JSON repair, provider factory selection and fallback rules |
| `test_openrouter_provider.py` | 13 | OpenRouter request format, retries, model cascade, 429 handling, batch prompt content, score clamping, JSON extraction |
| `test_gemini_provider.py` | 9 | Gemini request handling and failure behaviour (legacy provider, kept for comparison) |
| `test_nvidia_provider.py` | 1 | NVIDIA provider request handling (legacy) |
| `e2e/marketplace.spec.ts` | 1 (Playwright) | Candidate publishes, recruiter finds them with a paraphrased query, bids with terms, candidate sees the notification and accepts, recruiter confirms, response rate is 100 percent |
| `e2e/anonymity.spec.ts` | 1 (Playwright) | Anonymous candidate is hidden from an unrelated recruiter before and after another recruiter's bid, and revealed only to the bidding recruiter |
| `backend/scripts/smoke_e2e.py` | script | Signup, profile with GPA, assessment, report, publish, recruiter search, bid, accept, recruiter view, with per-step latency |

Totals counted from source: 305 `def test_` functions in `backend/tests/` (300 default lane, 2 in `test_postgres_lane.py`, 1 `postgres` test each in `test_semantic_matching_v2.py` and `test_adaptive_interview.py`, and 1 `slow`), plus 2 Playwright tests.

## 4. Latest results

| Lane | Command | Result |
| --- | --- | --- |
| Backend, default | `pytest` (from `backend/`) | **316 passed** (includes parametrised cases) |
| Backend, PostgreSQL and real-model | `pytest -m "postgres or slow"` | **5 passed** (4 PostgreSQL tests against Docker pgvector, 1 real-model test) |
| Playwright | `npx playwright test` | **2 of 2 passed** |
| Frontend static checks | `tsc --noEmit`, `npm run build` | Clean type check; build passes (last recorded in `docs/AUDIT_REPORT.md`; re-run before submission) |

Progress of the default lane across phases: 242 passed at the start of the audit, 272 after the security and scoring phase, 316 at the latest run.

[TEAM INPUT] Paste the final console output of the three commands (with date and commit hash) as an appendix before submission.

## 5. Performance measurements

Environment: local machine, Docker PostgreSQL with pgvector, stub AI provider, backend and database on the same host. Measured with `backend/scripts/smoke_e2e.py`.

| Operation | Local measurement | October report (remote Neon, live LLM) |
| --- | --- | --- |
| Assessment start | 0.15 to 0.21 s | 4 to 10 s per request |
| Answer submit | about 0.09 s on average | 4 to 10 s per request |
| Report generation | 0.43 to 0.61 s | 3 to 5 minutes |
| Recruiter search | 0.10 to 0.15 s | not reported separately |

Interpretation. The code path for these requests did not change in a way that explains a 50-fold improvement in the request endpoints. The October delays came from two external factors:

1. **Remote database latency.** Every request in the October setup crossed the network to a NeonDB instance, and each assessment request performs several round trips. Running the same queries against a local PostgreSQL removes that cost.
2. **LLM time.** A report requires one evaluation call to an external model (a free-tier OpenRouter model in October). Generation time is dominated by the model's response time and queueing, not by application code. With the stub provider this term is zero, which is why the report takes about half a second locally.

Consequences for the claims we can make:

- The local figures show that the **application overhead is small** (well under one second per request, including database access and, for search, pgvector).
- They do **not** show what a user will experience on a hosted deployment with a live model. That requires the measurements listed in Section 9.
- The report-time reduction between October and now should not be presented as an optimisation result; the compact batch prompt (one provider call per report) and background generation (`test_report_generation_jobs.py`) help, but the live figure is unmeasured.

## 6. Semantic search evidence

Search uses local `BAAI/bge-small-en-v1.5` embeddings (384-dimension, BERT architecture, via fastembed), stored in PostgreSQL with a pgvector HNSW cosine index and queried with the `<=>` operator (`backend/app/services/candidate_search_service.py`, migration `0009_pgvector_384.py`). The final match score is `0.55 x semantic + 0.30 x verified score + 0.10 x role fit + 0.05 x availability - integrity penalty (0, 2, 6 or 12)`.

Paraphrase ranking on live data (Docker PostgreSQL, real model, candidate profiles with distinct target roles):

| Recruiter query (paraphrase, no keyword from the profile role) | Top-ranked role |
| --- | --- |
| "someone who designs user interfaces and accessible web pages" | Frontend Engineer (Full Stack 2nd, Backend 3rd) |
| "engineer to build reliable server-side services and databases" | DevOps Backend Engineer, then Backend Engineer |
| "person to train machine learning models and build retrieval pipelines" | AI/ML Engineer (semantic 59.8 vs 39.4 for the next) |

Queries and rankings are from the phase 2 live run on Docker PostgreSQL (7 published profiles, BAAI/bge-small-en-v1.5). [TEAM INPUT] Add screenshots of the Discover page for these queries before submission.

These rankings were observed on live data when the semantic matching phase was merged (`docs/AUDIT_REPORT.md`, phase 2). The automated counterpart is `test_real_model_ranks_paraphrased_job_description` (`slow` lane), which asserts that a "scalable server-side services" query ranks the backend profile first among backend, frontend and ML profiles. The Playwright test additionally checks that the UI labels the result "Semantic vector match (BERT embeddings + pgvector)" and finds a frontend candidate from the paraphrase "someone who builds accessible user interfaces".

Limits: three queries over a small seeded set is a sanity check, not a retrieval benchmark. No precision/recall study against human relevance judgements has been done.

## 7. Security tests

| Area | Test | Result |
| --- | --- | --- |
| Code runner isolation (Docker, `pytest -m docker`) | `test_network_is_blocked`, `test_memory_cap`, `test_fork_bomb_contained`, `test_write_outside_work_fails`, `test_infinite_loop_times_out_within_7s`, `test_container_removed_after_run` in `test_sandbox_docker.py` | No network, 256 MB cap, 64 pids, read-only root, run killed on timeout, container removed |
| Hidden tests never reach the candidate | `test_question_payload_has_no_hidden_or_reference`, `test_report_payload_has_no_hidden_inputs`, `test_ai_prompt_never_carries_hidden_tests` in `test_code_runner_api.py` | No hidden inputs, expected values or reference code in any candidate response |
| Runner setting | `test_code_runner_backend_defaults_to_docker_and_refuses_unknown` | `CODE_RUNNER_BACKEND` is `docker` (default) or `off`; anything else is refused |
| Production startup guards | `test_production_refuses_unsafe_settings` (3 cases: default JWT secret, short secret, demo login on); `test_production_accepts_safe_settings` | Startup raises an error for each unsafe setting |
| Demo login | `test_demo_login_returns_404_when_disabled` | 404 when disabled |
| AI provider selection | `test_production_ignores_client_selected_ai_provider` | `X-AI-Provider` header ignored in production |
| Integrity severity | `test_client_severity_is_ignored_and_server_types_rejected` | Severity is decided on the server |
| Rate limits | `test_auth_is_limited_per_client_and_other_routes_are_not` | 31st auth request in a minute returns 429 with `Retry-After`; other clients and routes unaffected |
| Anonymity | `test_anonymous_profile_revealed_only_to_bidding_recruiter`; Playwright `anonymity.spec.ts` | Two recruiters, one bids: only the bidder sees the name; the other sees "Candidate #XXXXXX" before and after |
| Authorization | role-guard tests in `test_phase1.py`, `test_recruiter_marketplace.py`, `test_marketplace.py`, `test_integrity.py`, `test_code_execution.py` | Wrong role or non-owner is rejected |

Rate limit rules in `backend/app/core/rate_limit.py`: authentication 30 per minute per client; AI report generation and answer submission to the evaluator 6 per minute; AI chat and resume parsing 20 per minute; code execution 20 per minute; answer submission 60 per minute. The limiter is in-process (see Section 9).

Candidate code runs only in locked, single-use Docker containers (no network, capped memory, CPU and processes, read-only root, non-root user, no capabilities); the old subprocess runner is gone. Hosts without Docker, such as Vercel, set `CODE_RUNNER_BACKEND=off`: Run Code then reports the runner offline and coding answers are scored by the AI only. See `docs/RUNNER.md`.

## 8. Functional end-to-end evidence

- `backend/scripts/smoke_e2e.py` drives: candidate signup, profile with GPA, assessment, AI report, publish, recruiter signup, search, invite, candidate accepts, recruiter sees the acceptance. It passed end to end on Docker PostgreSQL with the stub provider.
- `e2e/marketplace.spec.ts` performs the same business flow through the browser, including the notification badge, bid terms displayed as "PKR 150,000 - 200,000 / month", acceptance, and the recruiter's "Confirm interview" action, then asserts a 100 percent response rate through `/api/v1/recruiter/reputation`.
- Migration `0008` (GPA scale, score version) and later migrations up to `0013` were applied to a fresh pgvector database in `test_migrations_reach_head_with_pgvector`. The backfill of the eight existing profiles ran on Docker PostgreSQL during phase 1.

## 9. Not yet verified

These items are not covered by any result above and must not be described as tested:

1. **Live DeepSeek at scale.** Two live runs were made, one local and one hosted (see "Live AI run" and "Hosted run"). The consistency of the evaluation across many candidates, and the quality of follow-up questions over a larger sample, have not been studied.
2. **Hosted cold starts and regions.** The hosted run (see "Hosted run" below) passed, but cold-start latency, including the first fastembed model download into `/tmp`, was not measured on its own, and the function and database regions were not tuned.
3. **Load testing.** No concurrent-user test was run. The in-process rate limiter keeps its counters in memory per instance, so it does not coordinate across several serverless instances.
4. **Retrieval quality at scale.** Search was checked on small seeded data. HNSW recall and latency with thousands of profiles are unmeasured.
5. **Integrity signal accuracy.** Server-side heuristics (typing speed, paste share, shingle similarity, stock AI phrases) have unit tests for their rules but no false-positive or false-negative study. They produce evidence for a human reviewer, not proof.
6. **Question bank review.** The 486 generated questions were validated for schema and duplicates but not reviewed by a person; they are marked unreviewed in the data.
7. **User studies.** No usability test with students or recruiters.
8. **Frontend unit tests.** There are none; the UI is covered only by type checking, the build, and two Playwright flows.
9. **Cross-browser and mobile testing.** Playwright ran in desktop Chrome only.

## 10. Known issues and risks

- Local latency figures use a stub provider and a local database and should be labelled as such wherever they are quoted.
- Playwright tests and the smoke script create accounts; run them only against local or release-branch environments. The hosted run on 3 December created test accounts on the Neon release branch.
- Test names and counts will change as development continues; regenerate the table in Section 3 before the final submission.


## Live AI run (3 December 2026)

Local stack: Docker PostgreSQL/pgvector, the real DeepSeek API (`deepseek-chat`, served as `deepseek-flash`) for evaluation, and LangChain `ChatDeepSeek` for follow-ups. Command: `scripts/smoke_e2e.py --llm-answers`. DeepSeek also wrote the candidate's answers, as a strong student would.

| Measure | Result |
| --- | --- |
| Questions answered | 7 (6 planned + 1 adaptive follow-up) |
| Verified Score | 84 (`v2_70ai_30gpa`) |
| Published, found by vector search, invite accepted | yes, yes, yes |
| Assessment start | 0.14 s |
| Answer submit (includes the LangChain follow-up decision) | 3.22 s average, 4.65 s max |
| Report generation | 13.2 s (October baseline: 3-5 min) |
| Recruiter search | 0.14 s |

A control run with filler answers that did not address the questions scored **40**. The publish gate (60) blocked it, so the evaluator does not reward generic text.

The follow-up questions the live decider generated built on the candidate's own statements. Examples:
- "Let's come back to the 901 SELECTs per request — which of the practices you listed actually explains that number?"
- "Your answer covered operational concerns rather than validation. Let's refocus: in FastAPI with Pydantic, ..."

## Hosted run (3 December 2026)

Production deployment on Vercel (`experimentalServices`: Next.js frontend, FastAPI backend under `/_/backend`) with the Neon release branch, live DeepSeek, LangChain follow-ups and local bge-small embeddings.

Smoke script: `scripts/smoke_e2e.py --base-url https://<deployment>/_/backend --llm-answers`.

| Measure | Result |
| --- | --- |
| Questions answered | 7 (6 planned + 1 adaptive follow-up) |
| Verified Score | 80 (`v2_70ai_30gpa`), published |
| Found by recruiter vector search (`matching_mode=vector`), invite accepted | yes, yes |
| Assessment start | 0.45 s |
| Answer submit (includes the LangChain follow-up decision) | 4.02 s average, 7.34 s max |
| Report generation | 12.84 s (October baseline: 3-5 min) |
| Recruiter search | 0.41 s |

Playwright against the same deployment (`E2E_LLM_ANSWERS=1`, so test candidates answer with DeepSeek and clear the publish gate): **2 of 2 passed** in 2.2 min (anonymity 57 s, marketplace flow 1.2 min).

Two defects appeared only on the hosted stack and were fixed before these results:

1. The Hugging Face downloader used by fastembed wrote to a read-only path (`os error 30`). The embedding provider now points every cache variable at `EMBEDDING_CACHE_DIR` (`/tmp/fastembed`).
2. `pgvector` was listed in `requirements.txt` but not in `pyproject.toml`, which Vercel installs from. The vector column then fell back to JSON: publish failed with "column embedding is of type vector but expression is of type json", and search failed parsing vector text. The package is now declared, `FlexibleVector` refuses to fall back on PostgreSQL, and `tests/test_dependency_manifests.py` checks that both manifests list the same packages.
