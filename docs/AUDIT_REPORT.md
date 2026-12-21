# HirdUp (SkillBid) — Proposal Audit

2 December 2026 · Audited clone: the repository at GitHub `master` `80d840d` (code identical to `0708987`; HEAD only adds the handoff doc).

Sources compared: `Final Year Project Proposal.docx` (March, written proposal), `SkillBid_FYP_Proposal_Defense.pptx` (deck), `HirdUp_Progress_Report.docx` (15 Oct), `HirdUp Abstract.docx` (Nov), and the existing `HIRDUP_CLAUDE_HANDOFF.md` audit (which claimed ~43%).

## Progress log

Plan: the execution plan. The phases are stacked PRs; merge them in order.

| Phase | PR | Status |
| --- | --- | --- |
| 0: P0 security + 70/30 score | [#1](https://github.com/AnasSM0/fyp-frontend/pull/1) | Open |
| 1: live Postgres baseline, smoke script, PG test lane | [#2](https://github.com/AnasSM0/fyp-frontend/pull/2) | Open |
| 2: real semantic matching (bge-small BERT embeddings + pgvector HNSW) | [#3](https://github.com/AnasSM0/fyp-frontend/pull/3) | Open. Paraphrased queries rank the correct role first on live data. |
| 3: adaptive interviewer (LangChain + DeepSeek follow-ups; heuristic when keyless) | [#4](https://github.com/AnasSM0/fyp-frontend/pull/4) | Open. Live LangChain + DeepSeek follow-ups confirmed locally and hosted (3 Dec). |
| 5: global and domain leaderboards, live rank recalculation | [#6](https://github.com/AnasSM0/fyp-frontend/pull/6) | Open |
| 6: recommendation feed (saved searches, hiring preferences, search history) | [#7](https://github.com/AnasSM0/fyp-frontend/pull/7) | Open |
| 7: bids with terms, pre-bid anonymity, notifications, company reputation | [#8](https://github.com/AnasSM0/fyp-frontend/pull/8) | Open. Also fixes keyword search, which previously matched every candidate. |
| 8: recruiter transcript, verified code, communication analysis, technical report, real data for mock pages | [#9](https://github.com/AnasSM0/fyp-frontend/pull/9) | Open |
| 4: skill tags, server-side integrity, question bank 48 → 534 | [#5](https://github.com/AnasSM0/fyp-frontend/pull/5) | Open. The bank was written by Antigravity (Gemini) from `SPEC.md`, then validated and de-duplicated. The Gemini quota is now exhausted for about 137 h. |
| 9: rate limiting, Playwright E2E, deployment runbook | [#10](https://github.com/AnasSM0/fyp-frontend/pull/10) | Open. Deployed to Vercel + Neon release branch on 3 Dec; hosted smoke and Playwright pass. |
| 10: cleanup, README, academic drafts (SRS, architecture, traceability, tests, thesis, deck) | [#11](https://github.com/AnasSM0/fyp-frontend/pull/11) | Open |

## Final status against the proposal (3 Dec 2026)

The scope is the written proposal with the approved changes: GitHub analysis removed, DeepSeek with LangChain, pgvector instead of Pinecone, and messaging and password reset out of scope. The row-by-row evidence (code and tests) is in `docs/fyp/TRACEABILITY.md`.

| Proposal area | Status |
| --- | --- |
| §1 Assessment: dynamic interviewer, adaptive follow-ups, anti-cheat, skill tagging | Implemented |
| §2 Ranking: weighted Verified Score (70/30 approved), domain leaderboards, dynamic recalculation | Implemented (the GitHub scraper is out of scope) |
| §3 Matching: semantic search, vector embeddings with cosine similarity, recommendation feed | Implemented |
| §4 Marketplace: bids with terms, anonymous profiles, bid management, company reputation | Implemented |
| §5 Reporting: technical report, verified code snippets, transcript with communication and confidence analysis | Implemented |
| Architecture: role portals, JWT, FastAPI services, PostgreSQL + pgvector, notification service | Implemented. Notifications use 30 s polling rather than a socket push. |
| Hosting on HTTPS | Done on Vercel + Neon (3 Dec): https://fyp-frontend-sigma-lyart.vercel.app |
| Testing | 316 backend and 2 Playwright tests pass. Live DeepSeek verified locally and on the hosted deployment; load testing not done. |
| Documentation | Drafts exist in `docs/fyp/` and the team needs to complete them; screenshots and citations are marked `[TEAM INPUT]` and `[CITATION NEEDED]`. |

All 22 feature and architecture checkpoints are implemented, against about 41% on 2 Dec. Live AI and the hosted deployment are verified. What remains is the team's part: merging the PRs, reviewing the generated questions, and finishing the documents.

**Hosted run (3 Dec 2026)** on production deployment `dpl_547xwfqALCRFzguWpf2PepKMvEMT` (branch `phase-10-docs`, commit `5542c23`):
- Smoke with DeepSeek answers: 7 questions (1 LangChain follow-up), Verified Score 80, published, found by vector search, invite accepted. Answer submit 4.02 s average, report 12.84 s, search 0.41 s.
- Playwright: 2 of 2 passed (`E2E_LLM_ANSWERS=1`).
- Two host-only defects fixed on the way: the Hugging Face cache needed `/tmp` (`7c0cd02`), and `pgvector` was missing from `pyproject.toml`, which Vercel installs from (`5542c23`, with a manifest-consistency test).

**Phase 1 notes (3 Dec):**
- Migration 0008 ran on Docker PostgreSQL/pgvector; the backfill covered all 8 existing profiles.
- `scripts/smoke_e2e.py` passed end to end with stub AI.
- Local latency is 0.1–0.2 s per assessment request. The October figure of 4–10 s came from remote Neon, not the code.
- Hosting stays on Vercel: about 353 MB of dependencies against a 500 MB limit, and up to 1800 s per request.
- **Done (3 Dec):** live DeepSeek smoke run locally (score 84) and hosted (score 80).

**3 Dec 2026 — branch `fix/p0-security-and-scoring` in the repository (2 commits)**

| Commit | Covers | Status |
| --- | --- | --- |
| `c720041` fix: close P0 security gaps and demo-data leaks | §8 P0 items 1–5 | Done |
| `7df16be` feat: Verified Score 70% AI + 30% GPA | §8 item 7 | Done |

Checks:
- Backend: 272 tests pass (242 before, plus 30 new ones for security, publish rule and scoring).
- Frontend: typecheck clean and build passes; lint unchanged at 14 warnings.
- Browser smoke test (frontend only):
  - A signed-out user is sent to `/login?next=…`.
  - A candidate who opens the company portal is sent to `/dashboard/student`.
  - Sign Out clears the stored session.
  - Onboarding shows GPA and GPA scale as required fields.
- Migration 0008: generated as SQL only (offline).

**Not verified:**
- Migration 0008 against a real PostgreSQL database.
- The full candidate→recruiter flow with the backend running.
- Report generation with live DeepSeek.

**What changes for local use:**
- **Backend `.env`:** copy the new lines from `backend/.env.example`: `APP_ENV` and `ENABLE_DEMO_LOGIN=true`. Without the second, demo login is off. (Superseded for the code runner: the setting is now `CODE_RUNNER_BACKEND=docker` or `off`, default `docker`; see `docs/RUNNER.md`.)
- **Frontend:** to rehearse offline, set `NEXT_PUBLIC_DEMO_FALLBACK=true` in `.env.local` (see the root `.env.example`).
- **Database:** run `alembic upgrade head`.
- **Existing candidates:** those with no GPA must add it before assessing or publishing.

**Code runner, still open:** it is still not a real sandbox. The denylist is tighter, the child process no longer inherits secrets, and it is off by default, but it must stay disabled on any public host. Production startup refuses to run with it enabled. (Closed since: the subprocess runner was replaced by locked Docker containers, see `docs/RUNNER.md`.)

---

## 1. Bottom line

| Scope used as yardstick | Completion | Notes |
| --- | --- | --- |
| **Full written proposal** (23 checkpoints: 18 features + 5 architecture/delivery) | **~39%** (2 implemented, 14 partial, 7 open → 9/23) | Lower than the handoff's 43%: two of its calls were too generous (see §3). |
| **Deck MVP list** (slide 6 — 6 items; reputation, EfficientNet anti-cheat, deep GitHub scraper, financial bidding moved to future) | **~58–67%** (3.5–4 of 6) | The demo path works end to end; the score formula, GitHub input and vector matching are the gaps. |

Which number is "true" depends on which scope your supervisor treats as binding. Nothing in the repo records an approved scope change.

**Deck MVP breakdown (slide 6, "In scope — MVP"):**

| MVP item | Status | Why |
| --- | --- | --- |
| AI-based technical interviews (Gemini/OpenAI) | 🟡 0.5 | Works with AI evaluation, but fixed question bank, not conversational. |
| Verified Score (AI + GitHub + GPA) | 🟡 0.5 | Weighted score exists; no GitHub input, different weights. |
| Vector-based candidate-to-job matching | 🟡 0.5 | Cosine path exists; stub embeddings by default; recruiter UI doesn't use it. |
| Student portal: assessment + profile | ✅ 1 | Onboarding, resume parse, assessment, results, publish all wired. Projects/settings pages are mock. |
| Recruiter portal: ranked candidate discovery | ✅/🟡 0.5–1 | Search → candidate view → shortlist → invite works on real data. Ranking is keyword overlap; leaderboard is mock. Implemented if "discovery" is the bar, Partial if "ranked semantic" is. |
| PostgreSQL + vector data layer | 🟡 0.5 | PostgreSQL + pgvector column in migrations; search never queries pgvector; Pinecone dropped. |
| **Total** | **3.5–4 / 6** | |

**Baseline health (re-run today, not copied from the handoff):**

| Check | Result |
| --- | --- |
| `tsc --noEmit` | Clean |
| `npm run build` (Next 16.2.6) | Passes, 28 routes, all static |
| `npm run lint` | 0 errors, 14 warnings (unused imports, one hook deps) |
| Backend `pytest` | **242 passed**, 1 deprecation warning (110 s, SQLite) |
| Live PostgreSQL/pgvector, real AI provider, hosted deploy | **Not verified** — tests run on SQLite with stub AI/embeddings |

---

**Decisions recorded 3 Dec 2026 (from Anas):**
- Binding scope = **full written proposal, with GitHub analysis excluded entirely** (no scraper, no GitHub term in the score). With the GitHub checkpoint removed, completion is **9 of 22 points, about 41%**.
- Deadline: 6+ weeks away.
- Nothing is deployed publicly; local only. Security fixes are P0 but not an emergency.
- Score weights: **Verified Score = 70% AI assessment + 30% GPA** (the proposal's 50:20 ratio with GitHub removed). Replaces today's 60/20/10/10. Communication stays inside the AI assessment score; the profile-links "project quality" term is dropped. **GPA is required** — no neutral fallback (see §8 item 7).
- LLM: **DeepSeek** (already integrated) replaces Gemini as the main model.
- Vector store: **no Pinecone**. Keep the current PostgreSQL setup.

## 2. Proposal checklist — verified status

Legend: ✅ implemented · 🟡 partial · ❌ open. "Δ" marks where I disagree with the prior handoff.

### Assessment engine (proposal §1)
| Commitment | Status | Evidence |
| --- | --- | --- |
| Dynamic chat-based LLM interviewer | 🟡 | Interview UI posts each answer (`interview/page.tsx:899`). Questions come from a fixed bank; AI only evaluates and coaches. No streaming/WebSocket anywhere. |
| Adaptive follow-ups from previous answer | ❌ Δ | Plan is frozen at session start (`assessment_service.py:1198,1219-1259`). `follow_up_templates` exist in seed data but are never copied into session questions. Handoff said Partial — nothing adaptive exists. |
| Anti-cheat & plagiarism | 🟡 | Browser events only (visibility, blur, copy, paste). Client chooses severity (`integrity_service.py:114,149`). No code/text similarity, no AI-text detection. LLM prompt "penalize copy-pasted" is the only content check. |
| Automated skill tagging | ❌ | `skill_area` lives inside per-answer JSON only (`evaluation_service.py:1723`). Recruiter skill filters use self-reported `profile.skills`. |

### Ranking & scoring (proposal §2)
| Commitment | Status | Evidence |
| --- | --- | --- |
| Verified Score = 50% AI + 30% GitHub + 20% GPA | 🟡 | Code uses **60% AI + 20% profile metadata + 10% communication + 10% GPA − integrity penalty** (`scoring_service.py:102-108`). "Project quality" is capped at 55/75 based only on whether URLs exist. Missing GPA = neutral 70, which rewards not entering one. GPA ≤ 4.0 is always read as 4-point scale. |
| GitHub API scraper | Excluded (3 Dec decision) | Out of scope. For reference: no GitHub API calls anywhere. GitHub URL is regex-extracted from resumes but **not even saved** — `CandidateProfile` has no `github_url` column (`models/profile.py:30-32`). |
| Global + domain leaderboards | ❌ | No backend endpoint. `company/leaderboard/page.tsx` is hardcoded mock arrays; "Load More" just changes text. Landing page links to it as "View live rankings". |
| Dynamic rank recalculation | 🟡 | New report + publish rebuilds the embedding. No persistent rank, no GitHub refresh. |

### Matching engine (proposal §3)
| Commitment | Status | Evidence |
| --- | --- | --- |
| Semantic talent search in recruiter portal | 🟡 | Portal calls `GET /api/v1/recruiter/candidates/search`, which is **keyword token-overlap** returned as `matching_mode="keyword_fallback"` (`recruiter_marketplace_service.py:303`). Its `semantic_match_percent` field holds the keyword score. UI labels anything not exactly `keyword_fallback` as "Vector". `location` filter is dropped. |
| Vector embeddings + cosine similarity | 🟡 Δ | `POST /search/candidates` does cosine — but default provider is `stub`: a SHA-256 bag-of-words hash, 64-dim, **not semantic** (`embedding_provider.py:62-89`, `config.py:61-62`). Gemini `text-embedding-004` is optional; failures silently fall back to stub. pgvector column exists but no `<=>` query or index — cosine is computed in Python over every row. Deck promised BERT/RoBERTa + Pinecone. Handoff said Implemented — it is Partial. |
| Smart recommendation feed | 🟡 (weak) | Recruiter dashboard runs one fixed query. A search-history model exists; no saved preferences. |

### Reverse marketplace (proposal §4)
| Commitment | Status | Evidence |
| --- | --- | --- |
| Interview bids with salary/perks | 🟡 | v1 composer: role, mode, message only. Service sets `salary_range=None` (`recruiter_marketplace_service.py:536`). Legacy `/invites` path accepts salary — two parallel invite APIs. |
| Anonymous profiles pre-bid | ❌ | No anonymity/gender/photo fields. `full_name` reaches recruiters before any bid. |
| Bid management (track, compare, accept/decline) | 🟡 | Accept/decline only on student dashboard (no error handling, `student/page.tsx:137-146`). Requests page lists but has no actions and reads a different endpoint (`/api/v1/candidate/requests` vs `/invites/candidate`). No comparison view. State transitions are correctly enforced server-side. |
| Company reputation / response rates | ❌ | Nothing. (Deck moved this to future scope.) |

### Evaluation reporting (proposal §5)
| Commitment | Status | Evidence |
| --- | --- | --- |
| AI technical performance summary | ✅ | Stored reports with strengths, weaknesses, question feedback; recruiter view renders it. |
| Code snippet verification | 🟡 | Code stored and AI-evaluated; Python-only test runner. Recruiters don't see code excerpts. |
| Transcript + communication/confidence analysis | 🟡 | Communication score exists; recruiters get only a short preview, no full transcript. |

### Architecture & delivery
| Commitment | Status | Evidence |
| --- | --- | --- |
| Role portals, JWT, PostgreSQL | ✅ (caveats) | Backend role guards + bcrypt work. **Frontend has no route guard** (no `middleware.ts`; layouts don't check token/role). "Sign Out" is a plain link to `/` that leaves the token in localStorage. |
| Notification service | 🟡 | `ActivityEvent` feed only; no read state, no alerts for bids or new top candidates. |
| API gateway / hosted HTTPS | 🟡 | `vercel.json` routes backend to `/_/backend`, but frontend defaults `apiBaseUrl` to `http://localhost:8000` — an un-configured deploy silently runs on demo data. No hosted run verified. |
| Testing / performance | 🟡 | 242 unit/integration tests. No live-provider, pgvector, load or end-to-end browser test. October latency (4–10 s per request, 3–5 min reports) not remeasured. |
| SRS, architecture docs, thesis, final deck | ❌ | Not in repo; status unknown. |

---

## 3. Where the prior handoff was too generous

1. **"Vector embeddings — Implemented"** → Partial. Default is a hash stub, not semantic; pgvector isn't used for the search itself; the recruiter UI never calls the vector path.
2. **"Follow-ups — Partial"** → Open. No answer-driven question exists in any code path.
3. **Foundation "Implemented"** hides that the frontend has no auth guard and logout doesn't log out.

---

## 4. Real vs mock — frontend page map

27 pages. **Real** = calls FastAPI. **Mixed** = real call, silently or visibly falls back to demo data. **Mock** = local arrays/Zustand only.

| Real | Mixed (fallback) | Mock / fake |
| --- | --- | --- |
| company dashboard, search, candidate, saved, offers; student requests, post-mortem, interview/prep | login, signup, onboarding, student dashboard, activity, results, visibility, interview | company **leaderboard, analytics, messages, settings**; student **projects, settings, messages**; **forgot-password**; Google/GitHub/LinkedIn buttons (900 ms timeout then redirect); "Save Draft", "Share Report", "Recruiter Notes" |

- `NEXT_PUBLIC_DEMO_FALLBACK` defaults to **true** (`src/lib/config.ts:19`). Any non-API error or 5xx flips pages to demo data. Login fallback drops users into a dashboard **with no token**. In a demo this hides a dead backend; in grading it can look like faked results.
- `<DemoControl/>` (Ctrl+Shift+D) and `<ProviderSwitcher/>` ("AI: default" button on every page) mount in production builds unconditionally (`layout.tsx:46-51`).
- No camera/mic readiness check (REQUIREMENTS PREP-01) — no `getUserMedia` anywhere. 45-min timer does nothing at zero.
- Unused: `useLeaderboardStore`, `useCompanyStore`, `withDemoFallback`.

---

## 5. Security findings (fix before any public hosting)

| Severity | Finding | Where |
| --- | --- | --- |
| **Critical** | **Code runner = remote code execution.** Candidate Python runs via `subprocess` on the API host, enabled by default, with an AST denylist that misses `importlib`, `sys`, `builtins`, `ctypes`, `getattr`. No `env=` → child inherits API keys, DB URL and JWT secret; stdout is returned to the caller. No memory/network limits. **Verified:** `_reject_dangerous_code` returns `None` (allowed) for `importlib.import_module("o"+"s")` and for `sys.modules`. **Reachable by anyone:** open signup as candidate → start assessment → reach a coding question → `POST /sessions/{id}/questions/{qid}/run-code` (only `require_candidate`, `routes/assessments.py:99-117`). | `code_execution_service.py:20-42,203-210`; `config.py:80` |
| **High** | Default JWT secret `"change-this-local-demo-secret"`; nothing refuses to start with it. Anyone knowing the repo can forge tokens on a misconfigured deploy. | `config.py:20` |
| **High** | `POST /auth/demo-login` is ungated and passwordless, and each call resets demo account passwords to a hardcoded value. | `routes/auth.py:62-72`; `demo_accounts.py:8,27` |
| Medium | Publish has no eligibility gate server-side (frontend requires score ≥ 60 on Results, none on Visibility). PUT profile is full-replace — saving without `profile_visibility` silently unpublishes. No unpublish endpoint. | `evaluation_service.py:2215-2229`; `results/page.tsx:653`; `visibility/page.tsx:307`; `routes/profiles.py:33-51` |
| Medium | Integrity severity is client-supplied → candidate can report their own events as low severity. | `integrity_service.py:114,149` |
| Medium | JWT in localStorage (XSS-readable); no rate limiting on auth or AI endpoints; `X-AI-Provider` header lets any client pick the paid provider. | `src/lib/api/auth.ts:3`; `routes/evaluations.py:38` |
| Low | Any recruiter can trigger embedding rebuilds for any candidate; saved-candidates list skips visibility re-check; question-bank summary is unauthenticated. | `routes/embeddings.py:33-39`; `marketplace_service.py:88-94` |
| Low | Test fixture contains real-looking personal contact details. | `backend/tests/test_resume_onboarding.py:97` |

No committed API keys found (checked logs, `.env.example`, all MCP/agent configs). Raw SQL: none (ORM only).

---

## 6. Repo hygiene

- Root clutter: empty `leaderboard.html`, 24 KB `leaderboard2.html`, one-off `convertToReact.js`, `convertStudentDashboard.js`, `updateTheme.js`, duplicate logo PNG at root, two empty tracked `.log` files.
- **Six overlapping context docs**: `AGENTS.md`, `CODEX_HANDOFF.md`, `handoff.md`, `HIRDUP_CLAUDE_HANDOFF.md`, `IMPLEMENTATION_REPORT.md`, `XLR8HIRE_CONTEXT.md` + `.planning/` (frozen 13 May: "0/14 complete", July 13 deadline) + `.stitch/`. Contradictory status for anyone (or any examiner) reading them.
- `README.md` is the create-next-app boilerplate — no setup, no architecture.
- Name drift: XLR8Hire (DB name, localStorage keys, tmp dirs, RAG dataset), SkillBid (deck), HirdUp (product). Pick one for the thesis.
- Agent tooling committed: `.agents/skills/caveman*`, `.cursor`, `.zed`, `.codex`, `.gemini`, `opencode.json`, `skills-lock.json`.
- Large files: `evaluation_service.py` 2229 lines, `assessment_service.py` 1694, `interview/page.tsx` 1564, `onboarding/page.tsx` 1417, `ai_provider.py` 1196, `results/page.tsx` 1084.
- Orphaned `Desktop\fyp-frontend.worktrees\agents-update-logo-dark-mode`: June snapshot, git metadata gone. Only unique content is an alternate `brand-logo.tsx` dark-mode approach; everything else is older than GitHub. Safe to discard once you confirm.

---

## 7. Stack (decisions applied)

| Proposal wording | Decision | Work left |
| --- | --- | --- |
| LLM: "LangChain and the Gemini API" | **DeepSeek** (already the default, `config.py:23`) | Make sure a DeepSeek key is set and stub evaluation is off. LangChain: wrap DeepSeek with `langchain-deepseek` if the supervisor expects LangChain by name; otherwise document direct API calls as the deviation. |
| Vector DB "Pinecone/pgvector" | **No Pinecone**; PostgreSQL stays | Optional: replace the Python cosine loop with a pgvector `<=>` query. The current loop is fine at FYP scale (hundreds of candidates). |
| Embeddings ("BERT/RoBERTa" in deck) | **Still needed.** DeepSeek has no embeddings API, and the default stub is a hash, not semantic | Local `sentence-transformers` model (e.g. `all-mpnet-base-v2`, BERT-family). Free, no key, CPU. Without it, "semantic search" can't honestly be claimed. |
| GitHub scraper | **Excluded** | None. Remove GitHub from score text in UI and docs. |
| API gateway + load balancer | Vercel services routing | Describe it in the architecture doc. |

**Keys needed:** DeepSeek only.

---

## 8. Remaining work — priority order

**P0 — integrity of the demo/grade — ✅ done 3 Dec (`c720041`)**
1. Disable code runner by default; pass `env={}`; move to a container or a judge API (Judge0/Piston) if kept.
2. Refuse startup with the default JWT secret outside dev; gate `demo-login` behind an env flag.
3. Default `NEXT_PUBLIC_DEMO_FALLBACK=false`; make any demo data visibly labeled; hide DemoControl/ProviderSwitcher in production.
4. Add `middleware.ts` route guard with role check; real logout (clear token).
5. One eligibility rule for publishing, enforced in the backend; make PUT profile a PATCH.

**P1 — core proposal features that examiners will ask about**
6. Real embeddings: local sentence-transformers (BERT) instead of the hash stub; rebuild stored embeddings; point the recruiter search page at the vector path and fix the "Vector"/"Keyword" label.
7. ✅ Done 3 Dec (`7df16be`). Verified Score = `0.70 × AI assessment + 0.30 × GPA (normalized 0–100) − integrity penalty`.
   - Change `calculate_verified_score` (`scoring_service.py:88-108`); drop the `project_quality` and separate `communication` terms (communication already feeds the AI score).
   - Store `score_version` on each report so older reports stay explainable; recompute published reports on migration.
   - **GPA required** (decided 3 Dec). Today `gpa` is optional (`schemas/profile.py:9`, onboarding field at `onboarding/page.tsx:758`) and a missing value scores 70. Changes:
     - Onboarding: GPA + scale (4.0 / 5.0 / 10.0) mandatory before the profile can be saved as complete; resume-parsed GPA (`resume_onboarding_service.py:395`) pre-fills but must be confirmed.
     - Backend: profile counts as complete only with GPA + scale; starting an assessment, scoring and publishing are refused (422 with a clear message) without them. Remove the `missing_neutral_fallback` and `invalid_neutral_fallback` branches in `normalize_gpa`.
     - Existing candidates without GPA: prompt on next login; their reports stay unpublished until it's filled, then get re-scored.
   - GPA is self-reported (`schemas/profile.py:9`). At 30% weight, label it "self-reported" in the recruiter view, or ask for a transcript.
   - The 4.0-vs-10.0 scale is guessed from the value (≤ 4.0 means 4-point scale); replaced by the explicit scale field above (new `gpa_scale` column + migration).
   - Update tests for the exact weights, and UI/docs that describe the formula.
8. Answer-driven follow-ups with DeepSeek: after each answer, one call decides "follow-up or next"; cap 1–2 follow-ups per question; persist turns so resume/retry keep them.
9. Real leaderboard endpoint (global + per role/domain) from published reports, recalculated on retake; replace the mock page.
10. Assessment-derived skill tags table (tag, level, evidence answer id) shown on profile and filterable in search.
10a. Question bank 48 → ~500 by role × difficulty, randomized, no repeats per candidate.
10b. Anti-cheat on the server: severity decided server-side, answer-time vs answer-length, paste ratio, code similarity across candidates.

**P2 — marketplace completeness**
11. Bid terms (salary range, perks) on v1 API + composer; accept/decline/compare on Requests; merge the two invite APIs.
12. Opt-in anonymous mode: server-side redaction of name/photo until bid accepted.
13. Notifications with read state (bid received, bid answered, new top candidate).
14. Recruiter evidence view: full transcript, code excerpts with test results.
15. Reputation: response rate computed from invite events (cheap) + simple post-interview rating.

**P3 — delivery**
15a. Replace or remove mock pages: company analytics/messages/settings, student projects/settings/messages, forgot-password, fake social login buttons.
16. Hosted run on Neon + DeepSeek; remeasure latency against the October baseline (4–10 s per request, 3–5 min reports).
17. Playwright E2E for candidate→recruiter→accept.
18. README, SRS, architecture/ER diagrams, test evidence, thesis, final deck.

---

## 9. Improvements & changes worth considering

- **Split the 2k-line services** (`evaluation_service.py` → prompt building / scoring / report persistence / job orchestration). Easier to test and to explain in the thesis.
- **Report latency**: run evaluation as a background job with status polling (partly there via locks); stream per-question feedback instead of one 3–5 min wait.
- **Question bank**: 48 seeded vs ~500 target. Generate with an LLM from the RAG dataset, then human-review; tag by role × difficulty; randomize with no-repeat per candidate.
- **Integrity**: server-side timing analysis (answer length vs time), paste-size ratio, and similarity of code answers across candidates (e.g. token shingles / MOSS-style). Cheap and demonstrable.
- **Consolidate docs** into one `README.md` + `docs/` (architecture, setup, requirements traceability). Archive `.planning/` and handoffs.
- **One product name** in code, DB and UI.
- **Kill dead/mock pages** or mark them "coming soon" — mock analytics with hardcoded numbers in a verified-talent product undermines the pitch.

---

## 10. Open questions for the team

1. Which scope is binding for final evaluation — written proposal or deck MVP?
2. Final submission / defense date?
3. Did the supervisor approve pgvector-over-Pinecone, OpenRouter/DeepSeek-over-LangChain, and the 60/20/10/10 weights?
4. Is a DeepSeek API key available for live runs?
5. Current split of work between the three members?
6. OK to clean repo clutter and consolidate docs?
7. Is anything deployed publicly right now (Vercel + Neon per the October report)? If yes, the code runner, default JWT secret and demo login are live problems today, not later P0 items.
