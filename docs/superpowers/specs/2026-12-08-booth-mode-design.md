# Booth Mode Design (exhibition)

Date: 2026-12-08. Status: approved by owner 2026-12-08. Branch: `phase-10-docs`.

## Intent

The final-year defense is an **open exhibition**, about one month away. There is no rubric. Every feature promised in the proposal must visibly work for strangers who walk up to the booth. The plan is to:

- set up booth laptops as the main way in;
- let a visitor scan a QR code and use the hosted site on their own phone as a fallback.

A visitor has a few minutes, no help, and no account. Booth mode turns the existing product into a self-serve walkthrough of the whole reverse marketplace:

> get interviewed by the AI, get a verified score, appear anonymously in the marketplace, switch to the recruiter side, find yourself, send yourself a bid, and see the name revealed.

Everything the visitor sees must be the real product, not a mock-up. That way nothing has to be explained away.

## Goals

1. **One tap from the start screen to a working candidate.** No signup, no email, no onboarding form for the quick path.
2. **Two paths on the start screen:**
   - **Quick tour:** about 7 minutes, 3 questions, anonymous.
   - **Full experience:** the normal signup, onboarding (resume upload, GPA), the full 6-question interview with follow-ups, then the same recruiter switch.
3. **Recruiter switch on the same laptop.** The visitor becomes a guest recruiter, searches in plain English, finds their own anonymous profile, and sends a bid. Their identity is revealed. They switch back and see the bid as the candidate.
4. **"Next visitor" reset.** It wipes everything the browser holds about the visitor and returns to the start screen, so the next person never sees the previous session.
5. **Live AI within a $10 DeepSeek budget**, with a hard cap. When the cap is hit, or the internet is down, the system falls back to the stub and the screen says so honestly.
6. **People standing behind the visitor are not counted** as "more than one face".
7. **The marketplace looks populated:** about 30 seeded candidates.
8. **A big-screen board** shows today's booth visitors by alias and score, refreshing by itself.
9. **Phone fallback on the hosted site** (part 4, see below).

## Non-goals

- New marketplace features beyond what is listed.
- Messaging, password reset, email. These are out of scope per the proposal changes.
- Multi-tenant or production-scale guest traffic. This is a one-day event.
- Changing the scoring formula. The formula stays 0.70 × AI + 0.30 × GPA − integrity penalty.

## Anti-goals (failure even if it "works")

- **Fake data shown as real.** Seeded candidates must be visibly marked as samples. A stub-graded report must say it was graded by the stub.
- **Leaking data between visitors.** Visitor B sees visitor A's session, drafts, name or bid.
- **One visitor or one bug draining the AI credits.**
- **The booth flow breaking normal (non-booth) behaviour.** With `BOOTH_MODE` off, the app behaves exactly as today, and every existing test passes.

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Booth mode **inside the app** behind a `BOOTH_MODE` switch. The backend gets a guest endpoint, a short assessment and an AI cap. The frontend gets the start screen, the switch and the reset. | It is the real product; nothing is faked. It touches auth and assessment code, so it needs tests. | **Chosen by owner** |
| B | **Launcher only** reusing the two existing demo accounts, with a database reset between visitors. | Fast to build. But every visitor and laptop shares one candidate and one recruiter (the current demo login has no per-visitor isolation), and the reset takes seconds and is fragile. | Rejected |
| C | A separate kiosk app. | Duplicates existing screens. | Dropped |

## Current state (facts the design builds on)

- **Demo login:**
  - `POST /auth/demo-login` returns one fixed candidate (`Alex Chen`) and one fixed recruiter (`Acme Corp`).
  - It is gated by `ENABLE_DEMO_LOGIN` and refused at startup in production.
  - It provides no isolation between visitors.
- **Starting an assessment:**
  - The backend requires a complete profile: `profile_complete`, `target_role`, `skills`, `tech_stack`, and a valid GPA and scale (`validate_profile_ready`).
  - The prep page offers "Complete Profile" otherwise. It never redirects automatically.
- **Assessment length is hard-coded at 6 planned questions:**
  - `ASSESSMENT_BUCKET_PLAN`, `DIFFICULTY_PLANS`, plus about 8 literal `6`s in `assessment_service.py`, including `len(questions) < 6` and `selected[:6]`.
  - `MAX_FOLLOW_UPS_PER_SESSION = 3`.
  - `StartAssessmentRequest` has only `force_new`.
- **Publishing:**
  - It is manual: `POST /evaluations/reports/{id}/publish`.
  - It needs a verified score of at least 60 (`PUBLISH_MIN_VERIFIED_SCORE`).
  - It builds the search embedding synchronously.
  - `anonymous_until_bid` defaults to False.
- **AI calls:**
  - They go through `build_ai_provider` with a fallback chain.
  - The stub is refused for evaluation unless `ALLOW_STUB_EVALUATION`.
  - The adaptive follow-up decider (`LangChainFollowUpDecider`) calls DeepSeek directly and is outside every audit.
  - `ai_call_audit` is in memory and per report. It records prompt characters, not tokens or cost.
  - There is no global budget.
- **Provider label:**
  - Report metadata records the provider (`report_json.provider_metadata`).
  - `providerStatusText` exists in `src/lib/candidate-view-adapters.ts` but no page uses it.
- **Face check:**
  - Every MediaPipe detection counts: `detections.length`, with no size filter.
  - Two or more faces for 2 s give `MULTIPLE_FACES_DETECTED` (high severity, 10 integrity points each, high-severity cap 40).
- **Leaderboard:**
  - Recruiter-only (`GET /api/v1/recruiter/leaderboard`).
  - Filters are domain and page only. There is no date or cohort filter and no auto-refresh.
- **Sign Out:**
  - It clears only the token and user keys.
  - The active and finished session ids, code drafts, the zustand store and the demo performance key all survive. **This is a cross-visitor leak today**, independent of booth mode.
- **Seeds:**
  - `search_demo_data` creates 5 published candidates with hand-written reports and real local embeddings, and no AI calls.

## Design

### Switches

- **Backend `BOOTH_MODE`** (`booth_mode: bool = False` in `Settings`). When off, the booth routes return 404 and nothing else changes.
- **Frontend `NEXT_PUBLIC_BOOTH_MODE`** (`appConfig.boothMode`). It shows the start screen at `/booth` and the booth controls. When off, `/booth` returns 404, the same way `/dev/kit` does today.
- **Backend `BOOTH_AI_DAILY_CALL_CAP`** (int, default 800). Only read when `BOOTH_MODE` is on.
- **Production:** guarded the same way demo login is, until part 4 decides otherwise.

### Part 1: the booth flow

**Data.** Add `is_booth_guest: bool` (default False, indexed) on `User`, in an Alembic migration `0014`. Everything booth-specific hangs off this flag: the board, the wipe, and the publish rule below.

**Guest endpoint.** `POST /booth/guest`. It is rate limited with the `auth` rule and only exists when `BOOTH_MODE` is on.

- Body: `{ role: "candidate" | "recruiter", visit_id: str, path: "quick" | "full", target_role?, gpa?, gpa_scale?, first_name? }`.
- It creates a fresh user `guest-<uuid>@booth.hirdup.local` with an unusable random password and `is_booth_guest=True`, and returns a normal `TokenResponse`.
- **Candidate, quick path.** The profile is complete and comes from a per-role template: target role, 5 skills and tech stack for that role, `experience_level="Student"`, university "Booth visitor", `anonymous_until_bid=True`. GPA and scale come from the start screen. The full name is `first_name`, or "Booth Visitor" if that is empty.
- **Recruiter.** A company profile "Booth Visitor Co", with the recruiter name taken from `first_name`.
- `visit_id` is generated in the browser. It ties the visitor's two accounts together in the browser only; the server just stores it on both users, so the board and the "this is you" hint can match them.

**Start screen** (`/booth`). It is full-screen and readable from 1.5 m:

```
            Get interviewed by AI. Then hire yourself.

   [ Quick tour, about 7 min ]          [ Full experience, 25 to 35 min ]
   Pick a role:  ( Frontend ) ( Backend ) ( Full Stack ) ( AI/ML ) ( Database )
   GPA:  [ 3.2 ] out of ( 4 ) ( 5 ) ( 10 )      First name (optional): [      ]
   Camera, AI grading and your data: one line + "what we store" link
```

- **Quick tour:** creates the guest candidate, then opens the prep page. The prep page shows "Short assessment: 3 questions".
- **Full experience:** creates a guest candidate with `path:"full"` and no profile, then opens the real `/onboarding` (resume upload, the AI onboarding assistant, the GPA fields). From there the visitor follows the normal standard-length assessment. The visitor skips the email-and-password signup form, since it proves nothing at a booth. They are a booth guest, so the wipe and the board include them. A link on the start screen still shows the real signup page to anyone who asks.

**Short assessment.**
- `StartAssessmentRequest` gains `length: "standard" | "short" = "standard"`.
- `"short"` is accepted only when `BOOTH_MODE` is on and the user is a booth guest; otherwise it is a 422.
- The short plan is 3 buckets, `role_conceptual`, `debugging`, `coding`, at difficulty `beginner, beginner, intermediate`. It allows at most **1** follow-up.
- The hard-coded 6s become `len(plan)` everywhere in selection, including the RAG path. Standard sessions must produce exactly the same plans as today; existing tests prove this.
- The length is stored in `session_plan_metadata["length"]`.

**Publish in booth.**
- After the report is ready, the quick path auto-publishes.
- **Full path (designer's call):**
  - A full-path guest is created with `anonymous_until_bid=True`, so the reveal moment exists.
  - Onboarding shows one line saying the profile stays anonymous until a recruiter bids.
  - The results page shows a guided **"Publish anonymously and see it as a recruiter"** button rather than auto-publishing, so the visitor sees the real publish step.
- **Booth guests publish regardless of `PUBLISH_MIN_VERIFIED_SCORE`.** Otherwise a visitor who scores 55 could never find themselves as a recruiter, and the tour would break. Such profiles carry a "Below 60: shown for the booth tour" note on the recruiter card. The rule stays in force for non-guests.
- Anonymity stays on until a bid, exactly as built.

**Recruiter switch.**
- The results page (and the visibility page) shows **"Now see it as a recruiter →"** when booth mode is on.
- It creates, or reuses for this visit, a guest recruiter with the same `visit_id`, swaps the stored session, and opens Discover with a suggested query built from the visitor's role ("someone who builds accessible user interfaces" for Frontend, and so on).
- The visitor's own card shows a **"This is you"** badge, matched on `visit_id`. The candidate id is not exposed.
- **Search scope for guest recruiters (designer's call):**
  - A guest recruiter's search and leaderboard show the seeded samples plus **their own visit's candidate only**. Other booth guests are left out.
  - This prevents visitor B from bidding on visitor A's look-alike card and seeing A's name.
  - The visitor's own card is **pinned first**, labelled "This is you", whatever its rank. Quick-path profiles are near-identical per role, and a low score could otherwise fall out of the top 10.
  - Real (non-guest) recruiters see everything as today.
  - The filter lives in `candidate_search_service` and `leaderboard_service`, keyed on the caller being a booth guest.
- After the bid, the identity is revealed (works today without reload).
- A **"Back to my candidate view"** button swaps sessions back. The bell shows the bid, and Accept works.
- Both tokens are kept in one localStorage key, `hirdup_booth_visit = { visit_id, candidate: {token, user}, recruiter?: {token, user} }`.

**"Next visitor" reset.**
- It is a button in both portals' sidebars in booth mode, and on the final screen.
- It clears every HirdUp key in localStorage and sessionStorage, by prefix or an explicit list, including the session ids, drafts, demo performance, `dev_ai_provider*` and the booth visit. It also resets the zustand store and the in-memory `latestSessionCache`, then returns to `/booth`.
- **The same full clear becomes the normal Sign Out behaviour.** This fixes the existing leak for everyone.
- An idle timer (5 minutes without input on a booth page) offers "Still there?" and resets after 30 s more.

### Part 2: booth safety

**AI budget cap.**
- New table `ai_usage_events`: `id, created_at, purpose, provider, model, session_id, prompt_tokens, completion_tokens, success`. Tokens come from the provider response when present, otherwise null.
- Every real-provider call is recorded: report evaluation, onboarding, resume parse, coach, and **the LangChain follow-up decider**.
- When `BOOTH_MODE` is on and today's successful real calls are at or above `BOOTH_AI_DAILY_CALL_CAP`:
  - the follow-up decider uses the heuristic;
  - evaluation is allowed to use the stub (booth overrides `allow_stub` for evaluation);
  - onboarding uses its existing stub.
- The same stub permission applies when the real provider fails (no internet), so a visitor never hits `report_failed` at the booth.
- **Honest labelling:**
  - The results page and the recruiter report show the provider line ("Graded by DeepSeek" or "Graded by the offline stub: AI budget reached / no connection") using the existing `provider_metadata` and `providerStatusText`.
  - The interview page note "Graded by the AI against the rubric" gets the same wording when the cap is already hit at start.
- **Operator view.** `GET /booth/usage` (booth mode only, no auth on the booth laptop network) returns today's calls, tokens and an estimated cost. Prices are config values (`BOOTH_PRICE_INPUT_PER_M`, `BOOTH_PRICE_OUTPUT_PER_M`), so the owner enters the current DeepSeek prices.

**Camera at a busy booth.** In `use-face-check.ts`, count only faces whose bounding-box area is at least **40%** of the largest face in the frame.
- People standing behind the visitor are smaller and are ignored.
- A second person sitting beside the visitor is about the same size and is still flagged.
- This applies **everywhere**, not only in booth mode, because it is more accurate in general.
- The 40% figure is a starting value, checked on the real webcam at the booth during the owner's hand check.

### Part 3: a populated marketplace and the big screen

**Seeds.**
- Extend `search_demo_data` to about **30 candidates** across the 6 domains, with varied scores from 62 to 94, varied universities, about a third anonymous, and real local embeddings, as today.
- Seeded profiles get a **"Sample"** tag on recruiter cards, the leaderboard and the board, so they are never presented as real people.
- Seeding stays idempotent.

**Board** (`/booth/board`).
- A full-screen page with no login, readable on a TV. It shows today's booth visitors (`is_booth_guest` and created today), ranked by verified score.
- Each entry shows the alias (or first name once revealed by a bid), role, score and integrity band. It also shows "N visitors today" and "Last finished: …".
- It is fed by `GET /booth/board` (booth mode only) and refreshes every 10 s.
- Seeded samples are not on the board; it is visitors only.
- **Offline-graded marker (designer's call):** a visitor whose report was graded by the stub shows a small "offline grading" marker on the board, on recruiter cards and on the leaderboard. Scores are never ranked side by side without that marker. The board and search responses gain the `actual_provider` field from `provider_metadata`.

### Part 4: phone fallback (hosted), sketched only

Phones use the hosted deployment, and that is production, so the following must change:

- **Guest endpoint.** It needs `BOOTH_MODE` allowed in production, with stricter limits: per-IP guest creation, the same daily AI cap, quick path only.
- **Coding question.** The code runner is refused in production. On the hosted quick path, the coding question is replaced by a second conceptual question, or shown read-only with an explanation. This is decided in part 4's own plan.
- **Separate board.** The booth laptop keeps its own local database and the hosted site has its own, so phone visitors appear on a separate hosted board. Part 4 decides whether that is acceptable.
- **Deploy.** Shipping requires the owner to push and deploy `phase-10-docs`.

Part 4 gets its own short design pass after parts 1 to 3 work.

### After the event

`python -m app.booth.wipe` deletes every booth-guest user and everything they own: profile, sessions, answers, integrity events, reports, embeddings, bids, notifications and reviews. It deletes in foreign-key order and prints counts. It has a `--dry-run` flag. It refuses to run against a non-local `DATABASE_URL` unless `--yes-hosted` is given.

## Testing

**Backend (pytest):**
- the guest endpoint for both roles and paths;
- a 404 when booth mode is off;
- short sessions produce 3 questions with at most 1 follow-up;
- standard sessions are unchanged;
- the short length is refused for non-guests;
- guests can publish below 60 and non-guests cannot;
- AI usage is recorded, including the follow-up decider;
- at the cap, the heuristic follow-up and the stub-graded report carry an honest provider label;
- the board returns only today's guests;
- the wipe removes everything for guests and nothing else.

**Frontend (Playwright UI, APIs mocked where possible):**
- the start screen shows both paths;
- the quick tour reaches the prep page with "3 questions";
- the recruiter switch shows "This is you";
- the switch back shows the bid;
- "Next visitor" leaves no HirdUp keys in storage;
- Sign Out also leaves none;
- the face size filter is covered by a unit test on detection boxes;
- `/booth` returns 404 with booth mode off.

**Manual run on a throwaway stack** with stub AI: two visitors in a row on one laptop, then the board on a second window.

## Calls made by the designer (owner may overrule)

- Quick-tour profiles are built from role templates. GPA is asked on the start screen and is not invented, because 30% of the score is GPA.
- Booth guests publish even below 60, with a visible note.
- The face filter at 40% applies everywhere.
- Seeded profiles are tagged "Sample".
- The AI cap counts calls rather than dollars, and the operator view estimates dollars from tokens.
- The short plan is concept, debugging and coding, with 1 follow-up maximum.
- The idle reset is 5 minutes plus 30 seconds.
- Guest recruiters see the samples plus their own visit's candidate only, and that candidate is pinned first with "This is you".
- Full-path guests are anonymous by default and publish through a guided button.
- Stub-graded visitors carry an "offline grading" marker everywhere scores are ranked.

## Left to the builder

Exact component structure, copy wording within the tone above, the role-template contents, the suggested-query wording, the migration details, and the styling of the start screen and board within the existing design system (`hirdup-unslop-redesign`).

## Booth deployment (owner's answer, 2026-12-08)

**One laptop.** It runs everything locally: Postgres (pgvector), the backend, the Docker code runner and the production frontend build.

- **Big screen.** The board is a second browser window on the same laptop, sent to a TV or monitor over HDMI.
- **Network.** The backend and frontend listen on `127.0.0.1` only. That makes the unauthenticated `/booth/board` and `/booth/usage` unreachable from the venue network.
- **Internet.** The only outside dependency is DeepSeek, preferably over the owner's phone hotspot rather than venue wifi.
- **AI cap and wipe.** The cap and the usage table live in the one database, so the $10 budget holds. The wipe guard works as written.
- **Booth startup.** A single start script or a documented checklist brings the whole stack up from cold, including seeding and a health check, so setup on the day is one command. This is part of part 1's deliverable.

**If a second laptop is confirmed later:** the first laptop becomes the server. Its backend listens on the hotspot address, and that address is added to `CORS_ORIGINS`. The second laptop is browser-only, using a frontend build whose `NEXT_PUBLIC_API_BASE_URL` points at the server. The board and usage endpoints then need either a shared secret or an IP allow-list. This is noted only; it is not built now.

## Open questions for the owner

None.
