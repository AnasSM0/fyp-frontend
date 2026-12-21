# Booth Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a self-serve exhibition mode, switched on with `BOOTH_MODE`. A visitor takes a short or full AI interview as a guest, switches to a guest recruiter, finds themselves anonymously, sends themselves a bid, and hands the laptop to the next visitor. It runs on one laptop, with a $10 AI cap, a live board, and an honest offline fallback.

**Architecture:**
- **Backend:** a `booth` route module and `booth_service`, driven by a `User.is_booth_guest` / `booth_visit_id` flag. Booth code is added at four points:
  - the assessment plan (short length);
  - publishing (guests may publish below 60);
  - recruiter visibility (a guest recruiter sees samples plus their own visit);
  - the AI provider factory (usage recording, daily cap, stub allowed).
- **Frontend:**
  - an `appConfig.boothMode` flag;
  - a booth visit store holding both guest sessions;
  - a full client reset, which Sign Out reuses;
  - new `/booth` and `/booth/board` pages;
  - small booth components on the existing prep, results, search and leaderboard pages.
- **With both flags off, behaviour is unchanged.**

**Tech Stack:** FastAPI, SQLAlchemy, Alembic, pytest (SQLite in-memory); Next.js 16 App Router, TypeScript, zustand, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-booth-mode-design.md` (approved 2026-12-08). Read it before starting any task. Part 4 (phone fallback on the hosted site) is **not** in this plan.

## Global Constraints

- **Branch:** work on `phase-10-docs`. Commit after each task. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push.
- **Secrets:** never open, read or print `backend/.env` or any secrets file.
- **No live AI calls:** no DeepSeek or other live AI calls in tests or by hand. Tests use stub or mocked providers.
- **Booth off means unchanged:**
  - With `BOOTH_MODE` off, every `/booth/*` backend route returns 404.
  - With `NEXT_PUBLIC_BOOTH_MODE` off, the `/booth` and `/booth/board` pages call `notFound()`.
  - The whole existing backend suite and the existing UI specs must still pass.
- **Production guard:** `validate_runtime_settings` must refuse to start in production when `booth_mode` is true.
- **Backend tests:** `cd D:/fyp-frontend/backend && .venv/Scripts/python.exe -m pytest <path> -q`. The full suite is `-q` with no path.
  - To override settings in tests, reuse the existing pattern: grep the tests for `get_settings.cache_clear` and `monkeypatch.setenv`.
- **Frontend checks:** `npx tsc --noEmit` and `npx eslint <changed files>` in `D:/fyp-frontend`.
- **UI tests:**
  - Booth specs run against a dev server on 3101 built with `NEXT_PUBLIC_BOOTH_MODE=true` and `NEXT_PUBLIC_DEMO_FALLBACK=true`. That is the launch.json entry `hirdup-frontend-booth-dev`, added in Task 5. Run them with `npx playwright test -c playwright.ui.config.ts e2e/ui/booth.spec.ts`. Mock APIs with `page.route`, as in `e2e/ui/rehearsal-fixes.spec.ts`.
  - Non-booth specs keep running on `hirdup-frontend-offline-demo`.
- **Values from the spec:**

  | Item | Value |
  |---|---|
  | Short plan buckets | `["role_conceptual", "debugging", "coding"]` |
  | Short difficulty | `["beginner", "beginner", "intermediate"]` |
  | Short follow-ups | at most 1 |
  | Face filter | 40% of the largest face's box area |
  | Idle reset | 5 minutes, then 30 seconds of "Still there?" |
  | Daily cap default | 800 calls |
  | Board refresh | every 10 s |
  | Seeded candidates | about 30, scores 62 to 94, about a third anonymous |

- **Copy, verbatim:**
  - "Get interviewed by AI. Then hire yourself."
  - "Quick tour, about 7 min"
  - "Full experience, 25 to 35 min"
  - "Now see it as a recruiter"
  - "This is you"
  - "Back to my candidate view"
  - "Next visitor"
  - "Still there?"
  - "Sample"
  - "offline grading"
  - "Below 60: shown for the booth tour"
  - "Publish anonymously and see it as a recruiter"
  - "Short assessment: 3 questions"

## Review Focus

These are failure modes the spec implies but no happy-path test covers. Each one is pinned by a test in the task named.

1. **Double click on "Quick tour", or the recruiter switch.** It must not create two guests. The guest endpoint is idempotent per `(visit_id, role)` (Task 1).
2. **Recruiter switch before the report is published.** The switch button stays disabled with "Preparing your profile…" until the report is published; it never opens an empty Discover (Task 6).
3. **DeepSeek fails mid-report at the booth.** No connection or a 5xx gives a stub-graded report with the provider label, not `report_failed` (Task 8).
4. **A stale session from the previous visitor in the browser.** Opening `/booth` clears all client state before anything else (Task 5).
5. **A guest recruiter types another guest's candidate URL.** The recruiter candidate profile returns 404 for another visit's guest (Task 4).

---

## Part 1: the booth flow

### Task 1: Booth switch, guest flags, guest endpoint

**Files:**
- Modify:
  - `backend/app/core/config.py` (new settings, production guard)
  - `backend/app/models/user.py` (two columns)
  - `backend/app/core/rate_limit.py` (`auth` rule covers `/booth/guest`)
  - `backend/app/main.py` (register router)
- Create:
  - `backend/alembic/versions/0014_booth_mode.py` (columns `users.is_booth_guest` boolean, not null, default false, indexed; `users.booth_visit_id` varchar(64), nullable, indexed)
  - `backend/app/services/booth_service.py`
  - `backend/app/schemas/booth.py`
  - `backend/app/api/routes/booth.py`
- Test: `backend/tests/test_booth.py`

**Interfaces:**
- **Produces, settings:**
  - `booth_mode: bool = False`
  - `booth_ai_daily_call_cap: int = 800`
  - `booth_price_input_per_m: float = 0.28`
  - `booth_price_output_per_m: float = 0.42`
- **Produces, model:** `User.is_booth_guest: bool`, `User.booth_visit_id: str | None`.
- **Produces, schema:** `BoothGuestRequest` with:
  - `role: Literal["candidate","recruiter"]`
  - `visit_id: str`, pattern `^[A-Za-z0-9-]{8,64}$`
  - `path: Literal["quick","full"] = "quick"`
  - `target_role: Literal["frontend","backend","full_stack","ai_ml","database"] | None`
  - `gpa: float | None`, `gpa_scale: float | None`
  - `first_name: str | None`, at most 40 characters
- **Produces, dependency:** `require_booth_mode()` raises `HTTPException(404, "Not Found")` when `booth_mode` is off.
- **Produces, service:** `booth_service.create_or_get_booth_guest(db, request: BoothGuestRequest) -> User`.
- **Produces, route:** `POST /booth/guest` returns the existing `TokenResponse` (reuse `token_for_user` from `app/api/routes/auth.py`).
- **Produces, template:** `booth_service.ROLE_TEMPLATES: dict[str, dict]`, keyed by `target_role`. Each entry gives `target_role` text, 5 `skills`, a `tech_stack` and a one-line project summary.

- [ ] **Step 1: Write failing tests** in `test_booth.py`. Enable booth mode for the module with the settings-override pattern.
  - `test_booth_routes_404_when_off`: with `BOOTH_MODE` unset, `POST /booth/guest` returns 404.
  - `test_quick_guest_candidate_is_ready_to_start`:
    - Request: role candidate, path quick, target_role frontend, gpa 3.2, gpa_scale 4.0, first_name "Sana".
    - Expect: 200 with `access_token`; the user is `is_booth_guest` with `booth_visit_id` equal to the request's; the email ends in `@booth.hirdup.local`; the profile has `full_name == "Sana"`, `anonymous_until_bid is True`, `profile_complete is True`, `university == "Booth visitor"`, 5 skills.
    - Expect: `POST /assessments/sessions` with that token returns 200 or 201.
  - `test_quick_guest_without_name_is_booth_visitor`: no `first_name` gives `full_name == "Booth Visitor"`.
  - `test_quick_guest_requires_role_and_valid_gpa`: missing `target_role`, or gpa 5.0 on scale 4.0, gives 422.
  - `test_full_guest_has_no_complete_profile`: path full gives a profile, or no profile, that is not complete. The anonymity default is `anonymous_until_bid is True` once a profile exists. `POST /assessments/sessions` returns 404 or 409.
  - `test_recruiter_guest_gets_company_profile`: `company_name == "Booth Visitor Co"`, and `recruiter_name` comes from `first_name`.
  - `test_guest_is_idempotent_per_visit_and_role`: two identical candidate calls give the same user id. A recruiter call with the same `visit_id` gives a different user with the same `booth_visit_id`.
  - `test_guest_password_cannot_log_in`: `/auth/login` with the guest email and any password returns 401.
  - `test_production_refuses_booth_mode`: `validate_runtime_settings` raises when `APP_ENV=production` and `BOOTH_MODE=true`.
- [ ] **Step 2: Run them, expect FAIL.**
  `.venv/Scripts/python.exe -m pytest tests/test_booth.py -q`. Expected: errors on the import of `booth_service`, or 404s.
- [ ] **Step 3: Implement.**
  - **Full-path anonymity.** A full-path guest gets **no** profile row at guest time. When `PUT /profiles/candidate/me` creates the profile for a booth guest and `anonymous_until_bid` is unset, it defaults to True.
    - Change the full-path test accordingly: there is no profile at first, and after a `PUT` with only `full_name`, `anonymous_until_bid is True`.
  - **Password.** Hash a random 32-byte token, so login is impossible.
- [ ] **Step 4: Run.** `tests/test_booth.py` passes, and the full backend suite passes.
- [ ] **Step 5: Commit.** `feat(booth): booth mode switch and guest accounts`

### Task 2: Short assessment length

**Files:**
- Modify:
  - `backend/app/schemas/assessment.py` (`StartAssessmentRequest.length`)
  - `backend/app/api/routes/assessments.py` (pass length)
  - `backend/app/services/assessment_service.py`:
    - the `ASSESSMENT_BUCKET_PLAN` and `DIFFICULTY_PLANS` users
    - the literal `6`s in `build_curated_session_plan` (`:736`, `:850`, `:889`, `:942`, `:946`)
    - `build_session_plan` (`:1316`)
    - `start_assessment_session` (`:1460`)
    - `follow_up_eligible` (`:1580`)
- Test: `backend/tests/test_booth.py` (new tests), plus the existing `test_assessments.py` and `test_adaptive_interview.py` unchanged.

**Interfaces:**
- **Consumes:** `User.is_booth_guest`, `settings.booth_mode`.
- **Produces, schema:** `StartAssessmentRequest.length: Literal["standard","short"] = "standard"`.
- **Produces, constants:**
  - `SHORT_BUCKET_PLAN = ["role_conceptual", "debugging", "coding"]`
  - `SHORT_DIFFICULTY_PLAN = ["beginner", "beginner", "intermediate"]`
  - `SHORT_MAX_FOLLOW_UPS = 1`
- **Produces, functions:**
  - `start_assessment_session(db, user, force_new=False, length="standard")`
  - `build_curated_session_plan(db, profile, *, session_seed=None, bucket_plan=None, difficulty_plan=None)`; `None` means the current standard plans.
  - `build_session_plan(db, profile, *, session_seed=None, length="standard")`. Short always uses the curated plan, even if RAG is enabled.
- **Produces, metadata:** `session.session_plan_metadata["length"]` is `"standard"` or `"short"`.

- [ ] **Step 1: Write failing tests.**
  - `test_short_session_has_three_planned_questions`:
    - A quick guest starts with `{"length": "short"}`.
    - `total_questions == 3`.
    - The question buckets in order are `role_conceptual`, `debugging`, `coding` (use `question_bucket`).
    - The metadata length is `"short"`.
  - `test_short_session_allows_one_follow_up`:
    - With `FOLLOW_UP_MODE=heuristic`, answer every eligible question in under 10 words.
    - At most 1 question has `kind == "follow_up"`, and `total_questions <= 4`.
  - `test_short_refused_for_non_guest`: the demo candidate with `length: short` gets 422 with detail "Short assessments are only available in booth mode."
  - `test_short_refused_when_booth_off`: 422 with the same detail.
  - `test_standard_plan_unchanged`: the demo candidate with no length gets 6 planned questions with the same bucket order as today. The existing selection tests must also still pass.
- [ ] **Step 2: Run, expect FAIL** (`length` is an unknown field, or 6 questions are returned).
- [ ] **Step 3: Implement.** Replace each literal 6 in curated selection with `len(bucket_plan)`. Leave the RAG path untouched. `follow_up_eligible` reads the cap from the session metadata length.
- [ ] **Step 4: Run** `tests/test_booth.py tests/test_assessments.py tests/test_adaptive_interview.py tests/test_question_bank_v2.py -q` until it passes, then the full suite.
- [ ] **Step 5: Commit.** `feat(booth): short three-question assessment for booth guests`

### Task 3: Booth publishing (guests below 60, quick path auto-publish)

**Files:**
- Modify:
  - `backend/app/services/evaluation_service.py` (`publish_report`, `:2455`)
  - `backend/app/services/assessment_service.py` (after `_mark_report_ready` in the report job path, `:2091`–`:2135`)
  - `backend/app/services/booth_service.py`
  - `backend/app/schemas/recruiter_marketplace.py` (or the module that defines `RecruiterCandidateSearchItem`)
  - `backend/app/services/recruiter_marketplace_service.py` (`candidate_item`)
- Test: `backend/tests/test_booth.py`

**Interfaces:**
- **Produces:** `booth_service.auto_publish_booth_report(db, session, report) -> None`.
  - It publishes when `booth_mode` is on, the candidate's user is a booth guest, and the session metadata length is `"short"`.
  - It reuses the same publish logic as `publish_report`, including the embedding rebuild and the recruiter alert.
  - It never raises; it logs `[BOOTH_AUTO_PUBLISH_FAILED]` instead.
- **Produces:** the threshold in `publish_report` is skipped when `booth_mode` is on and the user is a booth guest.
- **Produces:** `RecruiterCandidateSearchItem.booth_note: str | None = None`. It is "Below 60: shown for the booth tour" when the candidate is a booth guest and `verified_score < 60`.

- [ ] **Step 1: Write failing tests.**
  - `test_guest_can_publish_below_60`: give a guest a report with verified score 55, then publish. Expect 200 and `report.published`.
  - `test_non_guest_still_needs_60`: the demo candidate at 55 gets 422, as today.
  - `test_short_session_auto_publishes_after_report`:
    - A quick guest completes a short session with the stub AI (`DEFAULT_AI_PROVIDER=stub`, `ALLOW_STUB_EVALUATION=true`).
    - Run `generate_report_for_session_job` directly.
    - Expect the report published, `profile_visibility` true, and an embedding row present.
  - `test_full_path_does_not_auto_publish`: a standard session by a full-path guest stays unpublished.
  - `test_booth_note_on_card`: a recruiter search item for a guest at 55 has `booth_note == "Below 60: shown for the booth tour"`; at 70 it has `None`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Call `auto_publish_booth_report` only after the report is marked ready and committed. A publish failure must never turn a ready report into a failed one.
- [ ] **Step 4: Run** `tests/test_booth.py tests/test_evaluations.py tests/test_report_generation_jobs.py -q`, then the full suite.
- [ ] **Step 5: Commit.** `feat(booth): booth guests publish for the tour; quick path auto-publishes`

### Task 4: Guest-recruiter scope and "This is you"

**Files:**
- Modify:
  - `backend/app/services/recruiter_marketplace_service.py`:
    - `discoverable_profiles_with_reports` (`:62`)
    - `search_recruiter_candidates` (`:280`)
    - `get_discoverable_profile_or_404` (`:382`)
    - `get_recruiter_candidate_profile` (`:414`)
    - shortlist functions
  - `backend/app/services/leaderboard_service.py` (`ranked_entries`, `leaderboard`)
  - `backend/app/services/booth_service.py`
  - the search-item schema (`is_you`)
- Test: `backend/tests/test_booth.py`

**Interfaces:**
- **Produces:** `booth_service.visible_to_viewer(viewer: User | None, candidate_user: User) -> bool`.
  - It is True when the viewer is not a booth guest.
  - When the viewer is a guest, it is True for any non-guest candidate, and for a guest candidate with the same `booth_visit_id`.
- **Produces:** `discoverable_profiles_with_reports(db, viewer: User | None = None)`. Every recruiter-facing caller passes the recruiter.
- **Produces:** `RecruiterCandidateSearchItem.is_you: bool = False`. It is True when the viewer is a guest and the candidate's user shares the viewer's `booth_visit_id`.
  - On page 1 of a guest recruiter's search, that item is moved first, whatever the query or score.
  - It is still included if the query filter would drop it.

- [ ] **Step 1: Write failing tests.**
  - `test_guest_recruiter_sees_samples_and_own_visit_only`:
    - Setup: visit A (candidate published, recruiter), visit B (candidate published), and the seeded `search_demo_data`.
    - A's recruiter search returns the 5 samples plus A's candidate, never B's.
  - `test_own_card_pinned_first_with_is_you`: A's candidate at verified score 55 comes first with `is_you is True`, even for the query "accessible user interfaces".
  - `test_guest_recruiter_cannot_open_other_visit_profile`: `GET` of B's candidate profile with A's recruiter token returns 404.
  - `test_real_recruiter_sees_everyone`: the demo recruiter sees A's and B's candidates, and `is_you` is False everywhere.
  - `test_guest_leaderboard_scoped`: A's recruiter leaderboard has no B entry.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `tests/test_booth.py tests/test_recruiter_marketplace.py tests/test_leaderboard.py tests/test_marketplace_bids.py -q`, then the full suite.
- [ ] **Step 5: Commit.** `feat(booth): guest recruiters see samples and their own visit`

### Task 5: Frontend switch, booth visit store, full client reset, start screen

**Files:**
- Modify:
  - `src/lib/config.ts` (`boothMode`)
  - `src/lib/api/auth-service.ts` (`logout` calls the full reset)
  - `src/lib/api/assessment-service.ts` (export `resetAssessmentCache()` to clear `latestSessionCache`; `startAssessmentSession` accepts `length`)
  - `src/store/useMarketplaceStore.ts` (a `resetAll()` that restores the initial state)
  - `C:/Users/Anas SM/Desktop/fyp-frontend/.claude/launch.json` (entry `hirdup-frontend-booth-dev`: `cmd /c set NEXT_PUBLIC_BOOTH_MODE=true&& set NEXT_PUBLIC_DEMO_FALLBACK=true&& npm --prefix D:/fyp-frontend run dev -- --port 3101`)
- Create:
  - `src/lib/client-reset.ts`
  - `src/lib/booth/visit.ts`
  - `src/lib/api/booth-service.ts`
  - `src/app/booth/page.tsx`
- Test: `e2e/ui/booth.spec.ts`, plus a Sign Out case in the same file.

**Interfaces:**
- **Produces:** `appConfig.boothMode` (`NEXT_PUBLIC_BOOTH_MODE`, default false).
- **Produces:** `clearAllClientState(): void` in `client-reset.ts`. It:
  - removes every localStorage key starting `xlr8_`, `hirdup_` or `dev_ai_provider`;
  - removes the active and finished session keys and the code-draft keys (find the exact names in `assessment-service.ts` and `interview/page.tsx`; add any non-prefixed ones to an explicit list);
  - runs `sessionStorage.clear()`, `useMarketplaceStore.getState().resetAll()` and `resetAssessmentCache()`.
- **Produces:** `BOOTH_VISIT_KEY = "hirdup_booth_visit"` and type `BoothVisit = { visit_id; path: "quick" | "full"; candidate?: StoredSession; recruiter?: StoredSession }` in `visit.ts`, with these functions:
  - `startBoothVisit(path)`
  - `getBoothVisit()`
  - `saveBoothSession(role, tokenResponse)`
  - `activateBoothRole(role)`, which calls the existing `setApiSession` with the stored session and `setRole`
- **Produces:** `createBoothGuest(req)` (POST `/booth/guest`), `getBoothBoard()` and `getBoothUsage()` in `booth-service.ts`.
- **Produces:** `startAssessmentSession({ force_new, length?: "standard" | "short" })`.

- [ ] **Step 1: Write failing UI tests** (`e2e/ui/booth.spec.ts`, mocking `/booth/guest` and the profile and session calls):
  - `start screen shows both paths`: `/booth` shows:
    - "Get interviewed by AI. Then hire yourself.", "Quick tour, about 7 min" and "Full experience, 25 to 35 min";
    - the five role choices, GPA with scale, and optional first name;
    - one line on camera, AI grading and data, with a link to `/privacy`;
    - a small "See the normal signup page" link to `/signup`.
  - `quick tour creates a guest and opens prep`: pick Frontend, GPA 3.2 of 4, then Quick tour. The request body has `role: candidate, path: quick, target_role: frontend`. The URL becomes `/dashboard/student/interview/prep`.
  - `full experience opens onboarding`: the URL becomes `/onboarding`.
  - `opening /booth clears a previous visitor`: seed localStorage with `xlr8_api_token`, `hirdup_booth_visit` and a fake draft key, then open `/booth`. None of them remain.
  - `sign out clears all client state`: demo-login as candidate, seed a session-id key and a draft key, click Sign Out. No `xlr8_`, `hirdup_` or draft keys remain. This runs on the booth server too; Sign Out behaviour does not depend on the flag.
  - Add one case to `e2e/ui/rehearsal-fixes.spec.ts` or `smoke.spec.ts` on the non-booth server: `booth pages are hidden when booth mode is off`. `/booth` shows the 404 page.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** The start screen follows the spec's sketch and the existing design system. Text must be readable from 1.5 m: large type, high contrast. Submitting is disabled until a role and a valid GPA are given for the quick tour.
- [ ] **Step 4: Run.** `npx tsc --noEmit`, eslint on the changed files, then `npx playwright test -c playwright.ui.config.ts e2e/ui/booth.spec.ts` on the booth dev server. Then re-run `rehearsal-fixes`, `smoke` and `results` on the offline-demo server.
- [ ] **Step 5: Commit.** `feat(booth): start screen, visit store, full client reset on sign out`

### Task 6: Booth flow screens (short prep, recruiter switch, next visitor, idle)

**Files:**
- Modify:
  - `src/app/dashboard/student/interview/prep/page.tsx` (short request plus the "Short assessment: 3 questions" label when the visit path is quick)
  - `src/app/dashboard/student/results/page.tsx` (switch and guided publish)
  - `src/app/dashboard/student/visibility/page.tsx` (switch)
  - `src/app/dashboard/company/search/page.tsx` (read `?q=` and auto-run; "This is you" and `booth_note` on cards)
  - `src/components/dashboard/candidate-summary-card.tsx` (badges)
  - `src/app/dashboard/student/layout.tsx` and `src/app/dashboard/company/layout.tsx` (Next visitor button, idle guard, "Back to my candidate view")
  - `src/lib/api/types` for the search item (`is_you`, `booth_note`)
- Create:
  - `src/components/booth/recruiter-switch.tsx`
  - `src/components/booth/next-visitor-button.tsx`
  - `src/components/booth/idle-guard.tsx`
  - `src/lib/booth/suggested-query.ts` (role to query map; Frontend is "someone who builds accessible user interfaces"; the builder writes the others)
- Test: `e2e/ui/booth.spec.ts`

**Interfaces:**
- **Consumes:** Task 5's visit store and `createBoothGuest`, and Task 4's `is_you`.
- **Produces:** `<RecruiterSwitch report={…} />`:
  - It is disabled with "Preparing your profile…" until `report.published`.
  - On click it creates or reuses the visit's recruiter, activates it, and opens `/dashboard/company/search?q=<suggested query>`.
- **Produces:** `<NextVisitorButton />`, which runs `clearAllClientState()` and then `router.replace("/booth")`.
- **Produces:** `<IdleGuard />`. After 5 minutes without input it shows "Still there?"; 30 seconds later it does the same as Next visitor. Any input cancels it.
- All three render nothing unless `appConfig.boothMode` is on and a booth visit exists.

- [ ] **Step 1: Write failing UI tests.**
  - `quick visit starts a short session`: the prep page shows "Short assessment: 3 questions". Clicking Start sends `length: "short"`.
  - `recruiter switch waits for publish`:
    - With an unpublished mocked report, the switch button is disabled.
    - Once a published report is mocked, clicking it calls `/booth/guest` with `role: recruiter` and the same `visit_id`.
    - The URL contains `/dashboard/company/search?q=`.
  - `own card shows This is you`: a mocked search with `is_you: true` shows "This is you" on that card, and "Below 60: shown for the booth tour" when `booth_note` is set.
  - `back to my candidate view`: from the company portal the button activates the stored candidate session and lands on `/dashboard/student/requests`.
  - `full path shows guided publish`: an unpublished report on a full visit shows "Publish anonymously and see it as a recruiter". Clicking it calls publish, then switches.
  - `onboarding says profile stays anonymous`: on `/onboarding` during a full visit, the line "Your profile stays anonymous until a recruiter sends you a bid." is visible. With no visit, it is absent. (Add `src/app/onboarding/page.tsx` to this task's files.)
  - `next visitor wipes and returns to start`: after a visit, clicking "Next visitor" leaves no `xlr8_` or `hirdup_` keys and the URL is `/booth`.
  - `idle guard resets`: use `page.clock` to advance 5 minutes; "Still there?" is visible. Advance 30 s more and the URL is `/booth`.
  - `no booth controls without a visit`: demo login with no visit means no Next visitor button and no recruiter switch.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tsc, eslint and `booth.spec.ts`, then re-run `rehearsal-fixes`, `results`, `marketplace` and `a11y` on the offline-demo server.
- [ ] **Step 5: Commit.** `feat(booth): short prep, recruiter switch, next visitor and idle reset`

### Task 7: Booth start script and checklist

**Files:**
- Create:
  - `scripts/booth/start-booth.ps1`
  - `scripts/booth/stop-booth.ps1`
  - `docs/BOOTH.md`

**Interfaces:**
- **Produces:** `start-booth.ps1`, which does the following, each step printing what it did:
  1. Starts or reuses the container `hirdup-booth-postgres` (`pgvector/pgvector:pg16`, `127.0.0.1:55434`, a named volume `hirdup-booth-data`).
  2. Waits for `pg_isready`.
  3. Runs `alembic upgrade head`.
  4. Runs the seeds: `demo_accounts`, `question_bank` and `search_demo_data`.
  5. Starts uvicorn from `backend/` on `127.0.0.1:8000`, so the owner's `.env` supplies the DeepSeek key. The script only sets, as process environment variables:
     - `BOOTH_MODE=true`
     - `DATABASE_URL` pointing at the booth container
     - `CODE_RUNNER_BACKEND=docker`
     - `EMBEDDING_PROVIDER=local`, `RAG_EMBEDDING_PROVIDER=local`
     - `FOLLOW_UP_MODE=auto`
     - `ENABLE_DEMO_LOGIN=false`
     - `CORS_ORIGINS=http://localhost:3000`
  6. Builds the frontend with `NEXT_PUBLIC_BOOTH_MODE=true` and `NEXT_PUBLIC_DEMO_FALLBACK=false` (skipped with `-SkipBuild`), then starts it on `127.0.0.1:3000`.
  7. Polls `/health` and `/booth/usage`.
  8. Prints the two URLs to open: `http://localhost:3000/booth` and `http://localhost:3000/booth/board`.
- The script never reads or prints `.env`.
- **Produces:** `stop-booth.ps1` stops uvicorn and the frontend by port, and leaves the database container and volume alone.
- **Produces:** `docs/BOOTH.md`, a checklist for the day before and the day itself:
  - hardware: one laptop, a TV over HDMI for the board window, the phone hotspot;
  - the DeepSeek top-up and current prices to enter in `.env`;
  - the camera hand check from `docs/INTEGRITY.md`;
  - closing OBS, Teams and Zoom;
  - a dry run with two visitors;
  - watching `/booth/usage`;
  - the after-event wipe (Task 13).

- [ ] **Step 1:** Write the scripts and the doc.
- [ ] **Step 2: Verify by hand on the controller's throwaway setup** (not the owner's `.env`).
  - Run `start-booth.ps1 -SkipBuild` against the booth container with `DEFAULT_AI_PROVIDER=stub` exported, and confirm `/health` returns 200.
  - Then run `stop-booth.ps1`.
  - Remove the test container and volume afterwards.
- [ ] **Step 3: Commit.** `chore(booth): one-command booth start, stop and day checklist`

## Part 2: booth safety

### Task 8: AI usage recording, daily cap, stub fallback at the booth

**Files:**
- Create:
  - `backend/app/models/ai_usage.py` (`AIUsageEvent`, table `ai_usage_events`: `id` uuid, `created_at` tz now indexed, `purpose`, `provider`, `model`, `session_id` nullable, `prompt_tokens` int nullable, `completion_tokens` int nullable, `success` bool)
  - `backend/alembic/versions/0015_ai_usage_events.py`
  - `backend/app/services/ai_usage_service.py`
- Modify:
  - `backend/app/services/ai_call_audit.py` (`end_ai_call` gets `usage: dict | None = None` and calls `record_ai_usage`)
  - `backend/app/services/deepseek_provider.py` (pass `usage=body.get("usage")` on success)
  - `backend/app/services/interviewer_chain.py` (`decide_follow_up`)
  - `backend/app/services/ai_provider_factory.py` (`build_ai_provider`, `:173`)
  - `backend/app/api/routes/booth.py` (`GET /booth/usage`)
  - `backend/app/schemas/booth.py`
- Test: `backend/tests/test_booth_ai_budget.py`

**Interfaces:**
- **Produces:** `record_ai_usage(*, purpose, provider, model, success, prompt_tokens=None, completion_tokens=None, session_id=None) -> None`.
  - It is a no-op unless `booth_mode` is on, and skips `provider == "stub"` and purposes starting with `embedding`.
  - It writes through a module-level `usage_session_factory` (default `SessionLocal`; tests monkeypatch it to the test engine's sessionmaker).
  - It never raises.
- **Produces:** `booth_calls_today(db) -> int`, counting successful rows since local midnight.
- **Produces:** `booth_ai_budget_reached() -> bool`. It is False when booth mode is off; otherwise it compares against `booth_ai_daily_call_cap`.
- **Produces:** `booth_usage_summary(db) -> BoothUsageResponse` with `{date, calls, failed_calls, prompt_tokens, completion_tokens, estimated_cost_usd, cap, cap_reached}`. The cost is computed from the two price settings per million tokens.
- **Produces, factory behaviour in booth mode:**
  - `allow_stub` is True for evaluation.
  - If `booth_ai_budget_reached()`, the factory behaves as if `"stub"` were requested, with the fallback warning "AI budget for today reached; graded by the offline stub."
- **Produces, follow-up behaviour:** `decide_follow_up` uses `HeuristicFollowUpDecider()` when `booth_ai_budget_reached()`. After a `LangChainFollowUpDecider` call it records usage with purpose `follow_up_decision`, success true or false, and tokens None.

- [ ] **Step 1: Write failing tests** (booth mode on, mocked HTTP for DeepSeek; follow the `test_deepseek_provider.py` mocking pattern):
  - `test_deepseek_success_records_tokens`: a mocked response with `usage {prompt_tokens: 1200, completion_tokens: 300}` gives one row with those numbers.
  - `test_no_recording_when_booth_off`: same call with booth off; no rows.
  - `test_follow_up_decider_call_is_recorded`: a fake LangChain decider; one `follow_up_decision` row.
  - `test_cap_reached_switches_follow_up_to_heuristic`: insert `cap` rows today; the decider chosen is the heuristic, and no LangChain call is made (assert the fake was not called).
  - `test_cap_reached_grades_with_labelled_stub`: insert `cap` rows, then generate a report. The report is ready (not failed), `provider_metadata.actual_provider == "stub"`, and the warnings include "AI budget for today reached".
  - `test_provider_failure_at_booth_falls_back_to_stub`: DeepSeek is mocked to raise `URLError`. The report is ready, the provider is stub, and it is not `report_failed`. This is Review Focus 3.
  - `test_off_booth_still_refuses_stub`: booth off, `AI_REQUIRED_FOR_EVALUATION=true`, `ALLOW_STUB_EVALUATION=false`, DeepSeek failing. The behaviour is unchanged (`report_failed`).
  - `test_usage_endpoint`: `GET /booth/usage` returns the counts and cost for the inserted rows (1,000,000 prompt tokens at 0.28 give `0.28`). It returns 404 when booth is off.
  - `test_yesterday_rows_do_not_count`: rows dated yesterday do not count toward the cap.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `tests/test_booth_ai_budget.py tests/test_deepseek_provider.py tests/test_adaptive_interview.py tests/test_report_generation_jobs.py tests/test_grading_unavailable.py -q`, then the full suite.
- [ ] **Step 5: Commit.** `feat(booth): daily AI call cap with honest offline grading`

### Task 9: Honest provider labels and offline markers

**Files:**
- Modify:
  - `backend/app/services/recruiter_marketplace_service.py` (`candidate_item`, recruiter profile)
  - `backend/app/services/leaderboard_service.py` (entries)
  - the related schemas (`graded_offline: bool = False`)
  - `src/app/dashboard/student/results/page.tsx` (the provider line through `providerStatusText` in `src/lib/candidate-view-adapters.ts`)
  - `src/app/dashboard/company/candidate/report/page.tsx` (same line)
  - `src/app/dashboard/student/interview/page.tsx` (the note at `:178`)
  - `src/components/dashboard/candidate-summary-card.tsx` and `src/app/dashboard/company/leaderboard/page.tsx` ("offline grading" marker)
- Test: `backend/tests/test_booth_ai_budget.py`, `e2e/ui/booth.spec.ts`

**Interfaces:**
- **Produces:** `report_graded_offline(report) -> bool`, which is True when `report_json.provider_metadata.actual_provider` (or `provider`) is `"stub"`. It lives in `recruiter_marketplace_service`, and the leaderboard and the board (Task 12) reuse it.
- **Produces:** `graded_offline` on search items, leaderboard entries and the recruiter profile.
- **Produces, results page and recruiter report:**
  - "Graded by DeepSeek" for a real provider.
  - "Graded by the offline stub: AI budget reached" when the warnings contain "AI budget for today reached".
  - Otherwise "Graded by the offline stub: no connection".
- **Produces, interview page note:** "Graded by the AI against the rubric" stays unless `GET /booth/usage` (booth mode only) reports `cap_reached`. Then it reads "Graded by the offline stub today: AI budget reached".

- [ ] **Step 1: Write failing tests.**
  - Backend: `test_graded_offline_flag`. A stub report gives a search item and a leaderboard entry with `graded_offline is True`; a deepseek report gives False.
  - UI: `results show provider line`. Mocked `provider_metadata.actual_provider = "deepseek"` shows "Graded by DeepSeek"; `stub` with the budget warning shows "Graded by the offline stub: AI budget reached".
  - UI: `offline marker on cards`. A mocked search item with `graded_offline: true` shows "offline grading".
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** The provider line also shows outside booth mode: honest labelling is correct everywhere.
- [ ] **Step 4: Run** the backend tests named above and the full suite, then tsc, eslint, `booth.spec.ts`, and `results.spec.ts` plus `rehearsal-fixes.spec.ts` on the offline-demo server.
- [ ] **Step 5: Commit.** `feat(booth): show which provider graded, mark offline-graded scores`

### Task 10: Ignore background faces

**Files:**
- Modify:
  - `src/lib/face-check/face-tracker.ts` (a new pure function)
  - `src/lib/face-check/use-face-check.ts` (`:226`, use it before `tracker.observe`, and compute yaw on the kept face)
  - `docs/INTEGRITY.md` (one line on the 40% rule and the booth hand check)
- Test: `e2e/unit/face-tracker.spec.ts`

**Interfaces:**
- **Produces:** `primaryFaces<T extends { boundingBox?: { width: number; height: number } }>(detections: T[], minAreaRatio = 0.4): T[]`.
  - It keeps the detections whose box area is at least `minAreaRatio` times the largest box's area.
  - Detections with no box are kept.
  - The result is sorted with the largest first.
- **Produces:** `use-face-check` passes `faces: kept.length` and computes yaw from `kept[0]` when `kept.length === 1`.

- [ ] **Step 1: Write failing unit tests.**
  - `small background face is ignored`: boxes 200×200 and 100×100 (area ratio 0.25) give 1 face.
  - `similar face beside is kept`: 200×200 and 150×150 (0.5625) give 2.
  - `exactly 40% is kept`: 100×100 and an area of 4000 give 2.
  - `no detections`: `[]` gives `[]`.
  - `largest first`: the order is by area, descending.
- [ ] **Step 2: Run** `npx playwright test e2e/unit/face-tracker.spec.ts`, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the unit spec, then `e2e/ui/integrity.spec.ts` on the offline-demo server. It needs the fake camera tests to still pass. Then tsc and eslint.
- [ ] **Step 5: Commit.** `fix(integrity): ignore small background faces in the camera check`

## Part 3: a populated marketplace and the big screen

### Task 11: Thirty sample candidates, tagged "Sample"

**Files:**
- Modify:
  - `backend/app/services/search_demo_seed.py` (`DEMO_SEARCH_CANDIDATES` grows to 30; every seeded `report_json` gets `"sample": true`)
  - `backend/app/services/recruiter_marketplace_service.py` and `leaderboard_service.py` (`is_sample`)
  - the schemas
  - `src/components/dashboard/candidate-summary-card.tsx`
  - `src/app/dashboard/company/leaderboard/page.tsx`
  - `src/app/dashboard/company/candidate/page.tsx` ("Sample" badge)
- Test: the existing seed tests (find them with `grep -rn search_demo tests`) plus new ones in `backend/tests/test_booth.py`; `e2e/ui/booth.spec.ts`.

**Interfaces:**
- **Produces:** `report_is_sample(report) -> bool`, which reads `report_json.get("sample") is True`.
- **Produces:** `is_sample: bool = False` on search items, leaderboard entries and the recruiter profile.
- **Seed rules:**
  - Keep the existing 5 entries and emails unchanged.
  - Add 25 more across frontend, backend, full_stack, ai_ml, database and general.
  - Verified scores spread from 62 to 94; integrity mostly clean, with two moderate.
  - Universities vary: FAST NUCES, LUMS, NUST, COMSATS, UET, ITU, IBA.
  - About 10 of the 30 have `anonymous_until_bid=True`.
  - Names are plausible and Pakistani, and match no real person on purpose.
  - Each gets a distinct recruiter summary, strengths and weaknesses, so the embeddings differ.
  - Re-running the seed must not duplicate anything; it looks entries up by `seed_slug`, as today.

- [ ] **Step 1: Write failing tests.**
  - `test_seed_creates_thirty_samples_idempotently`: running the seed twice gives 30 published sample candidates and 30 embeddings, and about 10 are anonymous (between 8 and 12).
  - `test_is_sample_flag`: a seeded search item has `is_sample is True`; a guest's has False.
  - UI: `sample badge`: a mocked item with `is_sample: true` shows "Sample".
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the backend tests, including `tests/test_semantic.py`, `tests/test_semantic_matching_v2.py` and `tests/test_leaderboard.py`, then the full suite, tsc, eslint and `booth.spec.ts`.
- [ ] **Step 5: Commit.** `feat(booth): thirty labelled sample candidates for the marketplace`

### Task 12: Big-screen board

**Files:**
- Modify:
  - `backend/app/api/routes/booth.py` (`GET /booth/board`)
  - `backend/app/services/booth_service.py`
  - `backend/app/schemas/booth.py`
- Create: `src/app/booth/board/page.tsx`
- Test: `backend/tests/test_booth.py`, `e2e/ui/booth.spec.ts`

**Interfaces:**
- **Produces:** `booth_service.booth_board(db) -> BoothBoardResponse`:
  - `{ visitors_today: int, finished_today: int, last_finished_at: datetime | None, entries: list[BoothBoardEntry] }`.
  - Each `BoothBoardEntry` is `{ rank, display_name, role_label, verified_score, integrity_risk, graded_offline }`.
  - It holds today's booth-guest candidates with a published report, ranked with the leaderboard sort key.
  - `display_name` is the alias, or `full_name` once any bid on that candidate exists; reuse `identity_service`.
  - Samples are excluded.
  - It is capped at 20 entries.
- **Produces:** `/booth/board`, a full-screen page with no login. It shows the title, "N visitors today" and the ranked entries, with "offline grading" where set. It polls every 10 s and keeps the last data when a poll fails.

- [ ] **Step 1: Write failing tests.**
  - `test_board_lists_todays_published_guests_only`: a guest published today is included; a guest created yesterday, a sample and an unpublished guest are not.
  - `test_board_shows_name_after_bid`: the alias before a bid, the first name after.
  - `test_board_404_when_off`.
  - UI: `board refreshes`: a mocked board response, then a second response with one more entry. With `page.clock` advanced 10 s, the new entry appears.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** The layout is readable on a TV from 3 m, using the existing design tokens.
- [ ] **Step 4: Run** the backend tests and the full suite, then tsc, eslint and `booth.spec.ts`.
- [ ] **Step 5: Commit.** `feat(booth): live big-screen board of today's visitors`

### Task 13: After-event wipe

**Files:**
- Create:
  - `backend/app/booth/__init__.py`
  - `backend/app/booth/wipe.py` (run as `python -m app.booth.wipe [--dry-run] [--yes-hosted]`)
- Test: `backend/tests/test_booth_wipe.py`

**Interfaces:**
- **Produces:** `wipe_booth_guests(db, *, dry_run: bool) -> dict[str, int]`, returning a count per table. It deletes, in foreign-key order, everything owned by booth-guest users:
  - integrity events, answers, questions, sessions, reports, embeddings, invites and bids, notifications, company reviews, saved candidates and searches, and profiles;
  - then the users;
  - plus `ai_usage_events` rows for their sessions.
  - Find every table with a foreign key to `users` or `candidate_profiles` by reading `backend/app/models`.
- **Produces:** the CLI. It refuses unless the `DATABASE_URL` host is `127.0.0.1` or `localhost`, or `--yes-hosted` is given. It prints the counts, and does nothing beyond printing with `--dry-run`.

- [ ] **Step 1: Write failing tests.**
  - `test_wipe_removes_guests_and_everything_they_own`: two visits with sessions, reports, a bid and a notification, plus the demo accounts and samples. After the wipe, no booth-guest rows remain in any table. The demo accounts, the samples and their reports are untouched.
  - `test_dry_run_changes_nothing`.
  - `test_cli_refuses_remote_database`: the CLI entry function with a remote URL raises `SystemExit` with a non-zero code.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `tests/test_booth_wipe.py`, then the full suite. Also run it once on the Postgres lane if available: `pytest -m postgres tests/test_booth_wipe.py`, so foreign keys are enforced.
- [ ] **Step 5: Commit.** `feat(booth): after-event wipe of booth visitor data`

---

## After all tasks

The controller runs this once, not as a subagent task.

1. Start a throwaway stack with `start-booth.ps1` adapted to stub AI, with `CODE_RUNNER_BACKEND=docker` so the coding question runs.
2. Walk two visitors in a row on one browser:
   - a quick tour through the recruiter switch, the bid, "Back to my candidate view", Accept, then "Next visitor";
   - a second quick tour, checking that the first visitor is invisible to the second recruiter.
3. Keep `/booth/board` open in a second window. Confirm both visitors appear, and the name appears after the bid.
4. Set `BOOTH_AI_DAILY_CALL_CAP=0` and restart. Confirm the offline grading labels.
5. Run the wipe and confirm the guest rows are gone.
6. Tear everything down.
7. Record the results in the rehearsal report folder.
