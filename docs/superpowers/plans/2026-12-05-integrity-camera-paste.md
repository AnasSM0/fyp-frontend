# Integrity: Camera Face Check and Copy-Paste Blocking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An in-browser camera face check and blocked copy-paste that raise integrity events, a camera-off cap at 80, and a report that lists the browser and camera flags.

**Architecture:** The browser runs MediaPipe's face detector once per second on the local camera stream. A pure state machine turns detections into `NO_FACE_DETECTED` / `MULTIPLE_FACES_DETECTED` / `FACE_AWAY` events, sent through the existing `useIntegrityEvents` queue. Answer fields block paste and drop, and question content blocks copy; every attempt is recorded. The server caps integrity at 80 when any `CAMERA_DENIED` exists, records each camera-off reason once per session, and no longer counts blocked pastes toward `PASTE_HEAVY`. The student results page and recruiter report list the flags by type.

**Tech Stack:** Next.js 16 / React 19 / TypeScript, `@mediapipe/tasks-vision` 1.3.0, Playwright; FastAPI / SQLAlchemy / pytest.

**Spec:** `docs/superpowers/specs/2026-12-05-integrity-camera-paste-design.md`

## Global Constraints

- Work in `D:/fyp-frontend` on branch `phase-10-docs`. Commit; never push. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never read or print `backend/.env` or any secret.
- Default backend pytest suite stays network-free and green (1011 passing at the start). Run it from `backend/` with `.venv/Scripts/python -m pytest -q -p no:cacheprovider`.
- No video, frames, images, landmarks lists or face data are stored or sent anywhere. `details_json` carries only numbers and short labels.
- The only new dependency is `@mediapipe/tasks-vision` at exactly `1.3.0`. The face model comes only from `https://storage.googleapis.com/mediapipe-models/` (owner-approved download, 2026-12-05).
- `NEXT_PUBLIC_DEMO_FALLBACK` stays false in committed config.
- Severities and weights in `integrity_service.py` (`DEFAULT_SEVERITY`, `SEVERITY_WEIGHT`, `SEVERITY_CAP`) and the 0/3/8/15 penalty bands do not change. No new event types.
- Camera-off cap: any `CAMERA_DENIED` in a session → `integrity_score = min(score, 80)`, risk computed after the cap; the cap stays for the whole session.
- `CAMERA_DENIED` reasons: `declined`, `denied`, `no_device`, `in_use`, `model_failed`, `stopped`. Each reason except `stopped` is stored at most once per session (server-enforced); `stopped` is stored once per stop.
- Face-check constants (one place, `FACE_THRESHOLDS`): `noFaceMs 3000`, `multipleFacesMs 2000`, `facingAwayMs 3000`, `graceMs 1000`, `maxGapMs 5000`, `yawAwayRatio 0.35`; detection every `1000` ms.
- Exact copy:
  - Consent buttons: `Turn on camera`, `Continue without camera`. Consent dialog title: `Camera check`.
  - Self-view status: `Face detected`, `No face`, `More than one face`, `Facing away`, `Camera off`; button `Turn camera back on`.
  - Notices: `Pasting is disabled during the assessment.`, `Copying the question is disabled during the assessment.`, `No face detected for a few seconds. This has been recorded.`, `More than one face detected. This has been recorded.`, `Facing away from the screen. This has been recorded.`, `Camera is off. This has been recorded.`
  - Summary sentence: `The camera was off for part or all of this assessment.`
- UI follows the existing design tokens (`var(--color-*)`); no gradients, no font weight above 600, no uppercase tracked labels (`expectCleanScreen` in `e2e/ui/helpers.ts` enforces these).
- Live-stack e2e: backend on 127.0.0.1:8000 against a throwaway Postgres container `hirdup-e2e-postgres` (`pgvector/pgvector:pg16`, tmpfs, 127.0.0.1:55433, user/db `e2e`/`hirdup_e2e`), `alembic upgrade head`, `python -m app.seed.question_bank`. Env overrides (never edit `.env`): `DATABASE_URL` to that container, `DEFAULT_AI_PROVIDER=stub`, `ALLOW_STUB_EVALUATION=true`, AI fallbacks off, all four provider API keys empty, `EMBEDDING_PROVIDER=local`, `RAG_EMBEDDING_PROVIDER=local`, `FOLLOW_UP_MODE=heuristic`, `ENABLE_DEMO_LOGIN=true`, `RATE_LIMIT_ENABLED=false`, `CORS_ORIGINS=http://localhost:3101,http://127.0.0.1:3101`, a local JWT secret. Next dev on :3101 per `playwright.ui.config.ts`. Never use the QA database. Never call a real AI provider. Remove the container afterwards (`docker rm -f hirdup-e2e-postgres`). Never stop Docker Desktop, never `wsl --shutdown`, never touch `socialpublisher-*` containers.

## Review Focus

1. **Existing e2e specs that open the interview** now meet the consent dialog. Every spec that navigates to `/dashboard/student/interview` must pass it through the shared `passCameraConsent` helper (Task 5, Step 8).
2. **Model or runtime files missing or blocked** (postinstall skipped on a deploy, wrong public path, offline): the camera goes to `off` with reason `model_failed` and the interview stays usable (Task 5 e2e `model failure`).
3. **Hidden tab or throttled timers:** time with no observations longer than `maxGapMs` is not counted as "no face" (Task 4 unit test `gap ends spell`).
4. **Finish, navigation or unmount with an open spell:** the spell is recorded and flushed before the session closes or the page goes (Task 5 e2e `fake camera`, finish ordering in Task 5 Step 6).
5. **Reload loop declining the camera:** no stacked "Camera off" penalties (Task 1 dedupe tests, Task 5 e2e `reload`).
6. **Drag-and-drop and right-click paste** reach the answer fields without a keyboard paste: blocked too (Task 6 e2e `drop is blocked`).

---

### Task 1: Server — camera-off cap, camera dedupe, blocked pastes ignored by PASTE_HEAVY

**Files:**
- Modify: `backend/app/services/integrity_service.py`
- Modify: `backend/app/services/integrity_analysis_service.py` (`_paste_evidence`)
- Modify: `backend/app/schemas/integrity.py` (`IntegritySummary.penalty_breakdown`)
- Test: `backend/tests/test_integrity_camera.py` (new)

**Interfaces:**
- Produces: `CAMERA_OFF_INTEGRITY_CAP = 80`; `CAMERA_DENIED_REPEATABLE_REASONS = {"stopped"}`; `is_duplicate_event(existing_events, event_type: str, occurred_at: datetime, details: dict | None = None) -> IntegrityEvent | None`; `IntegritySummary.penalty_breakdown: dict[str, int | bool]` with new key `camera_off_cap: bool`.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_integrity_camera.py`. Reuse `start_session`, `auth_header` from `tests/test_integrity.py`. Build summary inputs as `SimpleNamespace(event_type=..., severity=..., duration_ms=..., details_json=...)`.

```python
def test_camera_denied_caps_integrity_at_80():
    summary = summarize_integrity_events([ev("CAMERA_DENIED", "high", details={"reason": "declined"})])
    assert summary.integrity_score == 80
    assert summary.risk_level == "moderate"
    assert summary.penalty_breakdown["camera_off_cap"] is True
    assert "The camera was off for part or all of this assessment." in summary.summary
    assert integrity_penalty(80) == 3

def test_cap_never_raises_a_lower_score():
    events = [ev("MULTIPLE_FACES_DETECTED", "high") for _ in range(4)] + [ev("CAMERA_DENIED", "high", details={"reason": "denied"})]
    summary = summarize_integrity_events(events)
    assert summary.integrity_score == 50
    assert summary.penalty_breakdown["camera_off_cap"] is False
    assert "camera was off" in summary.summary.lower()

def test_no_camera_event_no_cap():
    summary = summarize_integrity_events([ev("MULTIPLE_FACES_DETECTED", "high")])
    assert summary.integrity_score == 90
    assert summary.penalty_breakdown["camera_off_cap"] is False
    assert "camera was off" not in summary.summary.lower()

def test_camera_denied_same_reason_recorded_once(client, db_session):
    # batch: declined at t, declined at t+10s -> ignored_duplicates == 1
    # then POST /integrity/events single declined at t+20s -> returns the first event's id
    # GET /integrity/sessions/{id} -> exactly one CAMERA_DENIED

def test_camera_stopped_recorded_each_time(client, db_session):
    # two CAMERA_DENIED {"reason": "stopped"} 10 s apart -> both stored

def test_camera_denied_different_reasons_both_kept(client, db_session):
    # declined then denied 10 s apart -> both stored

def test_paste_heavy_ignores_blocked_pastes(client, db_session):
    # in-progress session with one answer; add PASTE_ATTEMPT {"pasted_chars": 5000, "blocked": True}
    # analyze_session_integrity(db_session, session) -> no PASTE_HEAVY
    # add PASTE_ATTEMPT {"pasted_chars": 5000} (unblocked) -> analyze again -> PASTE_HEAVY present
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend && .venv/Scripts/python -m pytest tests/test_integrity_camera.py -q -p no:cacheprovider`
Expected: FAIL (`integrity_score == 90`, missing `camera_off_cap`, duplicates stored, PASTE_HEAVY raised for blocked pastes).

- [ ] **Step 3: Implement**
  - `summarize_integrity_events`: after the score is computed, apply the cap when `events_by_type` has `CAMERA_DENIED`; `camera_off_cap` is true only when the cap lowered the score; compute `risk_level` after the cap; append the summary sentence (with a leading space) in every non-empty branch when a `CAMERA_DENIED` exists. `penalty_breakdown["total"]` stays the pre-cap sum.
  - `is_duplicate_event`: keep the 2 s same-type rule; also return the existing event when `event_type == "CAMERA_DENIED"`, the incoming `details.get("reason")` is not in `CAMERA_DENIED_REPEATABLE_REASONS`, and an existing `CAMERA_DENIED` has the same reason. Both `create_integrity_event` and `create_integrity_events_batch` pass `details_json`.
  - `_paste_evidence`: sum `pasted_chars` only for events whose `details_json.get("blocked")` is not truthy.
  - Schema: `penalty_breakdown: dict[str, int | bool]`.

- [ ] **Step 4: Run tests to verify they pass**, then the integrity and evidence files.

Run: `cd backend && .venv/Scripts/python -m pytest tests/test_integrity_camera.py tests/test_integrity.py tests/test_assessment_evidence.py tests/test_evaluations.py -q -p no:cacheprovider`
Expected: all PASS.

- [ ] **Step 5: Commit** `feat(integrity): cap integrity at 80 when the camera is off`

### Task 2: Server — browser and camera flag counts for the recruiter report

**Files:**
- Modify: `backend/app/schemas/recruiter_marketplace.py` (`RecruiterReportPreview`)
- Modify: `backend/app/services/recruiter_marketplace_service.py` (`get_recruiter_candidate_profile`)
- Test: `backend/tests/test_recruiter_marketplace.py`

**Interfaces:**
- Consumes: `SERVER_ONLY_EVENT_TYPES` from `app.schemas.integrity`.
- Produces: `RecruiterReportPreview.integrity_flags: dict[str, int] = Field(default_factory=dict)`; `browser_integrity_flags(report_json: dict) -> dict[str, int]` (counts from `report_json["integrity_summary"]["events_by_type"]`, server-only types and non-positive or non-int counts dropped; missing summary gives `{}`).

- [ ] **Step 1: Write the failing test** `test_recruiter_profile_lists_browser_integrity_flags`: create a published candidate with `create_published_candidate`, set the stored report's `report_json["integrity_summary"] = {"events_by_type": {"CAMERA_DENIED": 1, "PASTE_ATTEMPT": 3, "CODE_SIMILARITY": 2}}` (reassign the dict so SQLAlchemy sees the change, then commit), open `/api/v1/recruiter/candidates/{id}` as a recruiter.

```python
assert body["latest_report"]["integrity_flags"] == {"CAMERA_DENIED": 1, "PASTE_ATTEMPT": 3}
```

Also assert a report with no `integrity_summary` gives `{}` (the existing `test_recruiter_can_open_published_profile_but_not_unpublished` body).

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend && .venv/Scripts/python -m pytest tests/test_recruiter_marketplace.py -q -p no:cacheprovider`
Expected: FAIL with `KeyError: 'integrity_flags'`.

- [ ] **Step 3: Implement** the field and helper; no timestamps or details leave the server, only counts by type.

- [ ] **Step 4: Run** the same command plus `tests/test_marketplace_bids.py tests/test_marketplace.py`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(recruiter): browser and camera integrity flag counts on the report`

### Task 3: MediaPipe dependency and offline assets

**Files:**
- Modify: `package.json`, `package-lock.json`, `.gitignore`
- Create: `scripts/copy-mediapipe-assets.mjs`
- Create: `public/mediapipe/models/blaze_face_short_range.tflite` (committed)

**Interfaces:**
- Produces: runtime files served at `/mediapipe/wasm/` (copied from `node_modules/@mediapipe/tasks-vision/wasm/`, git-ignored); model served at `/mediapipe/models/blaze_face_short_range.tflite`.

- [ ] **Step 1:** `npm install --save-exact @mediapipe/tasks-vision@1.3.0`.
- [ ] **Step 2:** Write `scripts/copy-mediapipe-assets.mjs`: idempotent copy of every file in `node_modules/@mediapipe/tasks-vision/wasm/` into `public/mediapipe/wasm/`, creating the folder; exits non-zero with a clear message if the source folder is missing. Add `"postinstall"`, `"predev"` and `"prebuild"` scripts that run it. Add `/public/mediapipe/wasm/` to `.gitignore`.
- [ ] **Step 3:** Download `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite` to `public/mediapipe/models/blaze_face_short_range.tflite`.
- [ ] **Step 4: Verify.**

Run: `node scripts/copy-mediapipe-assets.mjs && ls public/mediapipe/wasm && node -e "const b=require('fs').readFileSync('public/mediapipe/models/blaze_face_short_range.tflite');console.log(b.length, b.subarray(4,8).toString())"`
Expected: the wasm folder lists `vision_wasm_internal.js` and `.wasm` (plus any other variants the package ships); the model is over 100000 bytes and prints `TFL3`. Record the model's size and SHA-256 in the task report.

- [ ] **Step 5:** `npx tsc --noEmit` and `npm run lint` pass. `git status` shows no files under `public/mediapipe/wasm/`.
- [ ] **Step 6: Commit** `build: bundle MediaPipe face detector for offline use`

### Task 4: Face tracker state machine (pure)

**Files:**
- Create: `src/lib/face-check/face-tracker.ts` (no imports from React, the DOM or MediaPipe)
- Test: `e2e/unit/face-tracker.spec.ts` (Playwright runner, no `page` fixture)

**Interfaces:**
- Produces:

```ts
export const FACE_THRESHOLDS: FaceThresholds; // values from Global Constraints
export interface FaceThresholds { noFaceMs: number; multipleFacesMs: number; facingAwayMs: number; graceMs: number; maxGapMs: number; yawAwayRatio: number }
export type FaceStatus = "face" | "no_face" | "multiple_faces" | "facing_away";
export type FaceFlagType = "NO_FACE_DETECTED" | "MULTIPLE_FACES_DETECTED" | "FACE_AWAY";
export interface FaceObservation { faces: number; yawRatio: number | null }
export interface FaceFlag { type: FaceFlagType; durationMs: number; details: Record<string, number> }
export interface FaceTrackerStep { status: FaceStatus; flagStarted: FaceFlagType | null; completed: FaceFlag[] }
export interface FaceTracker { observe(observation: FaceObservation, nowMs: number): FaceTrackerStep; close(nowMs: number): FaceFlag[] }
export function createFaceTracker(thresholds?: Partial<FaceThresholds>): FaceTracker;
export function statusFor(observation: FaceObservation, thresholds?: FaceThresholds): FaceStatus;
export function yawRatioFromKeypoints(keypoints: ReadonlyArray<{ x: number; y: number }>): number | null;
```

Rules the tests pin:
- `statusFor`: 0 faces → `no_face`; 2+ → `multiple_faces`; 1 face with `|yawRatio| > yawAwayRatio` → `facing_away`; else `face`.
- A spell starts at the first observation of a non-`face` status. A different status ends it only once that status has lasted `graceMs`; the spell's end time is when the different status began.
- `flagStarted` is set once per spell, on the observation where the spell's length first reaches its threshold.
- A finished spell at or over its threshold goes in `completed` with `durationMs = end − start`; `MULTIPLE_FACES_DETECTED` details carry `faces` (the most seen).
- If `nowMs − lastObservation > maxGapMs`, the open spell ends at the last observation time, then the new observation starts fresh.
- `close(nowMs)` ends any open spell at `nowMs` (or at the last observation if the gap exceeds `maxGapMs`) and returns it if over threshold; the tracker is then empty.
- `yawRatioFromKeypoints`: BlazeFace order (0 right eye, 1 left eye, 2 nose tip, …). Ratio = (nose.x − eye-midpoint.x) / eye distance; null with fewer than 3 keypoints or zero eye distance.

- [ ] **Step 1: Write the failing tests** (observations every 1000 ms):
  - `six second absence gives one flag`: face at 0, none 1000–6000, face 7000 and 8000 → one `NO_FACE_DETECTED` with `durationMs` 6000; `flagStarted` on the 4000 observation.
  - `two second glance gives nothing`: none at 1000 and 2000, then face → no flags, no `flagStarted`.
  - `brief reappearance does not split a spell`: none 1000–4000, face 5000, none 6000–9000, face 10000 and 11000 → one flag, `durationMs` 9000.
  - `second face for three seconds`: faces 2 at 1000–3000, then 1 face at 4000 and 5000 → one `MULTIPLE_FACES_DETECTED` with `durationMs` 3000 and `details.faces` 2.
  - `facing away for four seconds`: yaw 0.6 at 1000–4000, then 0 → one `FACE_AWAY`, `durationMs` 4000.
  - `close emits an open spell`: none 1000–5000, `close(6000)` → one flag, `durationMs` 5000.
  - `gap ends spell`: none at 1000 and 2000, next observation at 20000 (none) → the first spell (1000 ms, under threshold) is dropped; a later run of none from 20000 to 24000 flags with `durationMs` measured from 20000 only.
  - `yaw ratio`: frontal keypoints → `|ratio| < 0.1`; nose shifted by 0.6 eye distances → `> 0.35`; two keypoints → `null`.
- [ ] **Step 2: Run to verify they fail**

Run: `npx playwright test e2e/unit/face-tracker.spec.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `face-tracker.ts`.
- [ ] **Step 4: Run** the same command. Expected: all PASS. Also `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(integrity): face tracker state machine`

### Task 5: Camera consent, self-view and detection in the interview

**Files:**
- Create: `src/lib/face-check/use-face-check.ts`
- Create: `src/components/interview/camera-consent.tsx`, `src/components/interview/camera-self-view.tsx`
- Modify: `src/app/dashboard/student/interview/page.tsx`
- Modify: `src/lib/use-integrity-events.ts` (no behaviour change here beyond what the hook needs)
- Modify: `e2e/ui/helpers.ts` and every e2e spec that opens `/dashboard/student/interview`
- Test: `e2e/ui/integrity.spec.ts` (new; live stack; each test skips unless `backendAvailable()`)

**Interfaces:**
- Consumes: Task 4's tracker; Task 3's asset paths; `recordIntegrityEvent` and `flushIntegrityEvents` from `useIntegrityEvents` (the page destructures both).
- Produces:

```ts
export type CameraState = "consent" | "starting" | "on" | "off";
export type CameraOffReason = "declined" | "denied" | "no_device" | "in_use" | "model_failed" | "stopped";
export interface FaceCheck {
  cameraState: CameraState;
  status: FaceStatus | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  turnOn(): Promise<void>;
  decline(): void;
  closeOpenSpells(): void;
}
export function useFaceCheck(options: {
  enabled: boolean;
  record: (type: IntegrityEventType, details?: Record<string, unknown>, durationMs?: number) => void;
  flush: () => Promise<void>;
  onNotice: (message: string) => void;
}): FaceCheck;
// e2e/ui/helpers.ts
export async function passCameraConsent(page: Page, choice?: "without" | "camera"): Promise<void>;
```

- [ ] **Step 1: Write the failing e2e tests** in `e2e/ui/integrity.spec.ts`, signing in a fresh candidate the way `signInFreshCandidate` in `e2e/ui/code-runner.spec.ts` does (move it to `helpers.ts` if both specs need it), and reading events with `GET /integrity/sessions/{id}` and `GET /integrity/sessions/{id}/summary`:
  - `continue without camera records camera off`: the `Camera check` dialog shows; click `Continue without camera`; the self-view says `Camera off`; within 15 s the events include one `CAMERA_DENIED` with `details_json.reason == "declined"`; the summary's `integrity_score <= 80`.
  - `reload does not stack camera off`: decline, reload, decline again → still exactly one `CAMERA_DENIED`.
  - `fake camera shows no face and records it` (describe with `launchOptions.args` `--use-fake-device-for-media-stream`, `--use-fake-ui-for-media-stream` and `permissions: ["camera"]`): `Turn on camera`; the self-view shows `No face` and the notice `No face detected for a few seconds. This has been recorded.` appears; navigate to `/dashboard/student`; within 15 s the events include `NO_FACE_DETECTED` with `duration_ms >= 3000`. During the run, no request to the API carries a body with `data:image` or a non-JSON content type.
  - `browser refusal records denied` (fake device, no camera permission): `Turn on camera` → `Camera off`, one `CAMERA_DENIED` with reason `denied`, the answer box accepts typing.
  - `model failure records model_failed`: fake camera plus `page.route("**/mediapipe/**", route => route.abort())` → `Camera off`, reason `model_failed`, the answer box accepts typing.
  - `other pages load no face model`: visit `/dashboard/student` and `/dashboard/student/results`; no request URL contains `/mediapipe/`.
  - In `e2e/ui/interview.spec.ts` (offline, no backend needed): `demo interview has no camera dialog`: with demo fallback the interview page shows no `Camera check` dialog and requests nothing under `/mediapipe/`.
- [ ] **Step 2: Run to verify they fail** (stack per Global Constraints).

Run: `npx playwright test -c playwright.ui.config.ts e2e/ui/integrity.spec.ts`
Expected: FAIL (no `Camera check` dialog).

- [ ] **Step 3: Implement `use-face-check.ts`.**
  - `turnOn`: `getUserMedia({ video: true })`; map errors to reasons (`NotAllowedError`, `SecurityError` → `denied`; `NotFoundError`, `OverconstrainedError` → `no_device`; `NotReadableError`, `AbortError` → `in_use`); then dynamically `import("@mediapipe/tasks-vision")`, `FilesetResolver.forVisionTasks("/mediapipe/wasm")`, `FaceDetector.createFromOptions` with `modelAssetPath: "/mediapipe/models/blaze_face_short_range.tflite"`, `runningMode: "VIDEO"`, GPU delegate with a retry on CPU; any load failure → `model_failed` (stop the stream). On any failure: `record("CAMERA_DENIED", { reason })`, state `off`, notice `Camera is off. This has been recorded.`
  - `decline`: `record("CAMERA_DENIED", { reason: "declined" })`, state `off`.
  - Loop: every 1000 ms when the video has a frame, `detectForVideo(video, performance.now())`; build the `FaceObservation` (yaw only for exactly one face, via `yawRatioFromKeypoints`); feed the tracker with `Date.now()`; `flagStarted` → the matching notice; `completed` → `record(flag.type, flag.details, flag.durationMs)`.
  - Video track `ended` → close open spells, `record("CAMERA_DENIED", { reason: "stopped" })`, state `off`.
  - `closeOpenSpells`: `tracker.close(Date.now())` → record each.
  - Unmount: close open spells, record them, call `flush()`, stop tracks, close the detector, clear the timer.
  - `enabled` false: state stays `consent`, nothing runs.
- [ ] **Step 4: Implement the components.**
  - `CameraConsent`: `role="dialog"`, `aria-modal`, title `Camera check`, the spec §1 explanation (on-device check, nothing stored or sent but events, refusing is allowed but recorded and lowers the integrity score), buttons `Turn on camera` (disabled with a busy label while starting) and `Continue without camera`.
  - `CameraSelfView`: small mirrored `<video muted playsInline autoPlay>` with `aria-label="Camera self-view"`, a status line using the exact status copy, `Turn camera back on` when off. Fixed in a corner, never over the question, answer fields or buttons, including the coding split layout and a 375 px width.
- [ ] **Step 5: Wire the page.**
  - `const { flushIntegrityEvents, recordIntegrityEvent } = useIntegrityEvents(...)`; `useFaceCheck({ enabled: interviewMode === "backend", record: recordIntegrityEvent, flush: flushIntegrityEvents, onNotice: showIntegrityNotice })`.
  - A transient notice (`role="status"`, about 4 s) that Task 6 reuses.
  - While `cameraState === "consent"` in backend mode: show `CameraConsent`; answer submission is unavailable.
  - When the consent choice is made (decline, or `turnOn` settles either way): `setQuestionStartedAt(Date.now())`.
- [ ] **Step 6: Finish ordering.** In the finish handler call `faceCheck.closeOpenSpells()` before the existing `await flushIntegrityEvents()` that precedes `submitAssessmentForReport`.
- [ ] **Step 7: Run** the new spec. Expected: PASS.
- [ ] **Step 8: Existing specs.** Add `passCameraConsent(page, choice = "without")` to `e2e/ui/helpers.ts`: if the `Camera check` dialog appears within 5 s, click the matching button. Call it wherever a spec reaches the interview in backend mode. Today these specs mention the interview: `a11y.spec.ts`, `code-runner.spec.ts` (`openRunnableQuestion`), `interview.spec.ts` (`interview screen`), `review-fixes.spec.ts`; re-grep `e2e/` for `/dashboard/student/interview` and `Start Assessment`.

Run: `npx playwright test -c playwright.ui.config.ts e2e/ui/integrity.spec.ts e2e/ui/code-runner.spec.ts e2e/ui/interview.spec.ts e2e/ui/a11y.spec.ts e2e/ui/review-fixes.spec.ts`
Expected: PASS (the code-runner tests need the Docker runner warm, as in `docs/RUNNER.md`).
- [ ] **Step 9:** `npx tsc --noEmit`, `npm run lint`. Commit `feat(integrity): in-browser camera face check with consent`.

### Task 6: Block paste, drop and copy of the question

**Files:**
- Modify: `src/app/dashboard/student/interview/page.tsx`
- Modify: `src/lib/use-integrity-events.ts`
- Test: `e2e/ui/integrity.spec.ts`

**Interfaces:**
- Consumes: the transient notice from Task 5; `recordIntegrityEvent`.
- Produces: answer fields and code runner output marked `data-integrity-allow-copy`; window `paste`/`copy`/`cut` listeners skip events that are `defaultPrevented` or come from inside `[data-integrity-allow-copy]`.

- [ ] **Step 1: Write the failing tests** (after `passCameraConsent`; grant `clipboard-read` and `clipboard-write`):
  - `paste is blocked in every answer field`: write a sentinel with `navigator.clipboard.writeText`, focus each answer textarea present for the question type (written answer, approach note, code answer — use a coding question for the last two, as `openRunnableQuestion` does), press `Control+V` → value unchanged, notice `Pasting is disabled during the assessment.` visible; events include `PASTE_ATTEMPT` with `details_json.blocked == true` and `pasted_chars` equal to the sentinel's length.
  - `drop is blocked`: dispatch a `drop` event with a `DataTransfer` holding text on the written answer → value unchanged, `PASTE_ATTEMPT` with `blocked` true and `source == "drop"`.
  - `copying the question is blocked`: select the question text, `Control+C` → the clipboard still holds the previous sentinel; notice `Copying the question is disabled during the assessment.`; `COPY_ATTEMPT` with `blocked` true.
  - `copying own answer is allowed`: type into the answer, select it, `Control+C` → the clipboard holds the typed text; no new `COPY_ATTEMPT`.
- [ ] **Step 2: Run to verify they fail.** Same command as Task 5 Step 2. Expected: FAIL (paste goes through).
- [ ] **Step 3: Implement.**
  - Every answer `<textarea>`: `onPaste` → `preventDefault()`, `record("PASTE_ATTEMPT", { pasted_chars, blocked: true, field })`, notice; `onDrop` → same with the `DataTransfer` text length and `source: "drop"`; `onDragOver` prevented so a drop cannot insert.
  - Question content container (question text, guidance, examples, starter description): `onCopy` / `onCut` → `preventDefault()`, `record("COPY_ATTEMPT", { blocked: true })`, notice.
  - `use-integrity-events.ts`: paste listener returns early when `event.defaultPrevented`; copy/cut listener returns early when `event.defaultPrevented` or the target is inside `[data-integrity-allow-copy]`.
- [ ] **Step 4: Run** the integrity spec. Expected: PASS. `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5: Commit** `feat(integrity): block paste and copying the question`

### Task 7: Flags in the student results page and recruiter report

**Files:**
- Create: `src/components/dashboard/integrity-flags.tsx`
- Modify: `src/app/dashboard/student/results/page.tsx`, `src/app/dashboard/company/candidate/report/page.tsx`, `src/lib/api/types.ts` (`RecruiterReportPreview.integrity_flags?: Record<string, number>`)
- Test: `e2e/ui/integrity-report.spec.ts` (offline UI config; mock the report and recruiter candidate API responses with `page.route`)

**Interfaces:**
- Consumes: Task 2's `integrity_flags`; the student report's `report_json.integrity_summary.events_by_type`.
- Produces:

```ts
export const INTEGRITY_FLAG_LABEL: Record<string, string>;
export function browserIntegrityFlags(eventsByType: unknown): Array<{ type: string; label: string; count: number }>;
export function IntegrityFlagList({ eventsByType }: { eventsByType: unknown }): JSX.Element;
```

Labels: `CAMERA_DENIED` Camera off; `NO_FACE_DETECTED` No face visible; `MULTIPLE_FACES_DETECTED` More than one face; `FACE_AWAY` Facing away from screen; `PASTE_ATTEMPT` Paste attempt; `COPY_ATTEMPT` Copy attempt; `TAB_HIDDEN` Left the tab; `WINDOW_BLUR` and `WINDOW_FOCUS_LOST` Window lost focus; `LONG_INACTIVITY` Inactive for a minute; `RIGHT_CLICK` Right-click; `FULLSCREEN_EXIT` Left fullscreen; `EXCESSIVE_MOVEMENT` Excessive movement. Server-only types (`FAST_RESPONSE_ANOMALY`, `PASTE_HEAVY`, `CODE_SIMILARITY`, `AI_TEXT_PATTERN`) are dropped (they have their own evidence list); unknown types show their raw name; sorted by count, highest first.

Ruling: "Paste attempt" / "Copy attempt" instead of the spec's "Paste blocked" / "Copy blocked", because reports from before this change hold unblocked pastes under the same type.

- [ ] **Step 1: Write the failing tests:**
  - `results page lists flags`: mocked report with `events_by_type` `{CAMERA_DENIED: 1, PASTE_ATTEMPT: 3, CODE_SIMILARITY: 2}` → `Camera off` with 1, `Paste attempt` with 3, no `Similar to another candidate` inside the flag list, and the line `The camera was off for part or all of this assessment.`
  - `recruiter report lists flags`: mocked recruiter candidate with `latest_report.integrity_flags` `{NO_FACE_DETECTED: 2}` → `No face visible` with 2 under `Integrity review`, above the server evidence list.
  - `old report without flags`: no `integrity_summary` / `integrity_flags` → `No browser or camera flags were recorded.` and no error.
  - `expectCleanScreen` at 1440 and 375 on both pages.
- [ ] **Step 2: Run to verify they fail.**

Run: `npx playwright test -c playwright.ui.config.ts e2e/ui/integrity-report.spec.ts` (Next on :3101 with demo fallback, per the config comment)
Expected: FAIL.

- [ ] **Step 3: Implement** the component, and render it on the results page next to the existing integrity score breakdown and on the recruiter report under `Integrity review`, above `IntegrityEvidenceList`. Keep the "for review, not proof" note.
- [ ] **Step 4: Run** the spec plus `e2e/ui/results.spec.ts`. Expected: PASS. `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5: Commit** `feat(reports): list browser and camera integrity flags`

### Task 8: Docs

**Files:**
- Create: `docs/INTEGRITY.md`
- Modify: `AGENTS.md` (the webcam lines near 123 and 146), `docs/fyp/THESIS_DRAFT.md` (camera future-work item near line 435 and any section describing integrity), `docs/fyp/DEFENSE_DECK.md`, `docs/fyp/TRACEABILITY.md` (row 31), `backend/README.md` (integrity section, lines near 155–195), `README.md` (one link line to `docs/INTEGRITY.md`)

- [ ] **Step 1:** `AGENTS.md`: replace the webcam rule with `Webcam face check is approved: on-device detection, events only; never store or send video, frames or images.` Keep the "timestamped metadata only" rule.
- [ ] **Step 2:** `docs/INTEGRITY.md`: what is checked (browser events, camera, blocked copy-paste, server checks); what is stored and never stored; the score (weights, repeat and duration penalties, the 80 cap, the 0/3/8/15 bands) with the spec's worked examples (camera refused → 80, 3 points; 3 blocked pastes → 88, 3 points; 6 → 74, 8 points); the known limits from the spec; the demo script from the spec including "demo accounts must type different answers"; an owner hand-check list (lean out 5 s, second person 3 s, turn away 4 s, glance down 1–2 s gives nothing, paste, copy, report shows each).
- [ ] **Step 3:** Thesis, deck, traceability, backend README: camera moves from future work to built, with what it detects, that it runs on the device, that only events are stored, and the limits. Change no other claims.
- [ ] **Step 4:** Check every file path and number in the new text against the code.
- [ ] **Step 5: Commit** `docs: integrity camera check and copy-paste blocking`

### Task 9: Whole-branch verification

- [ ] **Step 1:** Backend full suite: `cd backend && .venv/Scripts/python -m pytest -q -p no:cacheprovider`. Expected: all pass (1011 + new).
- [ ] **Step 2:** `npx tsc --noEmit`, `npm run lint`, `npm run build` (the prebuild copies the MediaPipe files). Expected: clean.
- [ ] **Step 3:** `npx playwright test e2e/unit`. Expected: PASS.
- [ ] **Step 4:** Offline UI suite: `npx playwright test -c playwright.ui.config.ts` with Next on :3101 in demo fallback. Expected: the same pass/fail set as before this plan, plus the new specs passing. Name any failure and whether it predates this plan.
- [ ] **Step 5:** Live-stack specs (Global Constraints stack): `e2e/ui/integrity.spec.ts`, `code-runner.spec.ts`, `interview.spec.ts`, `a11y.spec.ts`, `review-fixes.spec.ts`. Expected: PASS. Remove the throwaway container afterwards.
- [ ] **Step 6:** Record in the report what could not be verified: real-face detection (owner hand check in `docs/INTEGRITY.md`).
