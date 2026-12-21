# Integrity: Camera Face Check and Copy-Paste Blocking — Design

Date: 2026-12-05. Branch: phase-10-docs. Status: draft for owner approval.

## Intent

HirdUp is a final-year project graded on how well its core features work: the
code runner, AI grading, and integrity checks. This piece is integrity. During
the demo an examiner should be able to try to cheat and watch the system notice:
lean out of the camera, bring a second person into frame, try to paste an
answer, try to copy the question out. Each attempt should show up in the
candidate's report and, where it matters, in the score.

Owner decisions from brainstorming:

- Camera: an in-browser face check. Only events leave the browser; no video or
  images are stored or sent.
- Camera refused, unavailable or stopped: the interview continues, the problem
  is flagged, and the report says the camera was off.
- Camera off caps the integrity score at 80 ("moderate" risk, 3 verified-score
  points), so refusing the camera has a visible, modest cost.
- Copy-paste: blocked and recorded.
- Library: MediaPipe Face Detector (`@mediapipe/tasks-vision`, Apache-2.0).

## Goals

1. A consent step before the interview that explains the camera check and asks
   for the camera.
2. A small live self-view with a face status indicator while the interview runs.
3. On-device face detection about once per second that raises
   `NO_FACE_DETECTED`, `MULTIPLE_FACES_DETECTED` and `FACE_AWAY` events, and
   `CAMERA_DENIED` when the camera is refused, unavailable or stops.
4. Integrity score capped at 80 for any session with a `CAMERA_DENIED` event.
5. Paste and drag-and-drop blocked in every answer field; copy and cut of the
   question text blocked; every blocked attempt recorded.
6. The candidate results page and the recruiter report list the browser and
   camera flags in plain words with counts, and say when the camera was off.
7. Thesis, defense deck, traceability, backend README and AGENTS.md updated so
   the camera is described as built, not future work.

## Non-goals

- Storing or sending video, frames, images or face data of any kind.
- Identity verification (matching the face to a profile photo).
- Gaze tracking, eye tracking, audio monitoring, screen recording.
- Fullscreen enforcement (`FULLSCREEN_EXIT` stays unused).
- `EXCESSIVE_MOVEMENT` (stays unused).
- Changing the 0/3/8/15 penalty bands, the severity weights, or the server-side
  checks in `integrity_analysis_service.py`.
- The AI grading and code runner work.

## Anti-goals (failure even if it "works")

- Flags for normal behaviour: glancing at the keyboard, a brief turn of the
  head, a flicker in detection.
- Any image or frame leaving the browser.
- The interview blocked or stalled by the camera, the model failing to load, or
  a slow device.
- The demo depending on internet access to load the face model.
- A slower question flow or a heavier site outside the interview page.
- The candidate flagged without being told: every flag shows a short notice.

## How integrity works today (facts from the code)

- Browser events: `src/lib/use-integrity-events.ts` listens for
  `visibilitychange`, `blur`, `paste` (records `pasted_chars`), `copy`, `cut`,
  `contextmenu` and 60 s inactivity, queues events and sends them in batches
  every 7 s to the integrity batch endpoint. It runs only when the interview is
  in `"backend"` mode (`interview/page.tsx`, `useIntegrityEvents(backendSessionId,
  interviewMode === "backend")`). Paste is not blocked.
- Server: `integrity_service.py` stores each event with a server-assigned
  severity (`DEFAULT_SEVERITY`; the client's severity is ignored), drops
  duplicates of the same type within 2 s, and `summarize_integrity_events` turns
  them into a 0-100 integrity score: severity weights low 1 / medium 4 / high 10
  capped per severity at 5 / 20 / 40, plus a repeat penalty (types seen more
  than 3 times, max 10) and a duration penalty for `DURATION_EVENT_TYPES` over
  10 s (max 15). Risk: >= 95 clean, >= 85 low, >= 70 moderate, else high.
- `integrity_penalty` (`scoring_service.py`) maps the score to a verified-score
  penalty: < 60 → 15, < 75 → 8, < 90 → 3, else 0.
- The camera event types already exist in the schema and severity table:
  `CAMERA_DENIED` high, `NO_FACE_DETECTED` medium, `MULTIPLE_FACES_DETECTED`
  high, `FACE_AWAY` medium. `NO_FACE_DETECTED` and `FACE_AWAY` are already
  duration events. Nothing in the frontend sends them; there is no camera code.
- Today a refused camera (one high event) scores 90, "low" risk, 0 points off.
- Report: the integrity score and risk level are shown; `IntegrityEvidenceList`
  (`src/components/dashboard/assessment-evidence.tsx`) lists only server-side
  signals. Browser events (tab switch, paste, camera) are not listed anywhere,
  only folded into the score. `integrity_summary.strongest_flags` and
  `events_by_type` are in `report_json` but unused by the UI.
- Answer inputs are plain `<textarea>` elements in `interview/page.tsx` (text
  answer, code answer and one more), not a code-editor library, so `onPaste` /
  `onDrop` handlers block reliably.
- A page reload resumes an in-progress session (`getStoredActiveAssessmentSessionId`).
- `AGENTS.md` says: "Do not implement webcam frontend or raw video storage unless
  explicitly approved." The owner has approved the webcam front end with no
  storage. The thesis (`docs/fyp/THESIS_DRAFT.md` around line 435), defense deck
  and `docs/fyp/TRACEABILITY.md` describe camera proctoring as future work.
- Rehearsal saw a 15-point penalty: test accounts typed the same filler answers,
  so `CODE_SIMILARITY` fired across them. That is correct behaviour; the demo
  accounts need different answers (demo setup, not code).

## Approaches considered (face detection)

- **MediaPipe Face Detector (chosen).** `@mediapipe/tasks-vision` 1.3.0,
  Apache-2.0, maintained by Google. BlazeFace short-range model (small) with six
  keypoints per face (eyes, nose tip, mouth, ears), enough to estimate a turned
  head. WASM runtime about 10 MB, GPU with CPU fallback. Files can be served
  from the app itself.
- **face-api.js.** Easy API but last release 2022, built on an old
  TensorFlow.js; bigger and slower. Rejected.
- **Browser `FaceDetector` (Shape Detection API).** No download, but behind a
  flag in Chrome; fails on an examiner's normal browser. Rejected.

Owner picked MediaPipe.

## Design

### 1. Consent and camera start

- When the interview page reaches `"backend"` mode, a consent panel shows before
  the question area is usable. It says, in plain words: the camera checks that
  one face is visible and facing the screen; this runs on the device; no video,
  images or face data are stored or sent; only events such as "no face for 6
  seconds" are recorded; refusing is allowed but is recorded and lowers the
  integrity score.
- Buttons: "Turn on camera" and "Continue without camera". Neither blocks the
  interview.
- "Turn on camera" calls `getUserMedia({ video: true })`. Success starts the
  self-view and detection. Failure (`NotAllowedError`, `NotFoundError`,
  `NotReadableError`, or the model failing to load) records `CAMERA_DENIED`
  with `details_json.reason` (`denied`, `no_device`, `in_use`, `model_failed`,
  `declined`) and the interview continues.
- "Continue without camera" records `CAMERA_DENIED` with reason `declined`.
- On a reload of an in-progress session the panel shows again (a browser that
  already granted the camera starts it without a prompt).
- Builder's call (ruled after the builder check): `CAMERA_DENIED` is recorded at
  most once per reason per session (`declined`, `denied`, `no_device`, `in_use`,
  `model_failed`), so reloading and declining again does not add "Camera off"
  events. `stopped` is recorded once per stop. The server enforces this (it
  ignores a `CAMERA_DENIED` whose reason the session already has, except
  `stopped`), so a reload loop cannot stack penalties.
- Builder's call: the current question's timer (`questionStartedAt`) restarts
  when the candidate makes the consent choice, so time on the consent panel does
  not count toward answer time or the fast-response check.
- The camera stops (track `ended`, device unplugged): `CAMERA_DENIED` with
  reason `stopped`, once per stop. The self-view shows "Camera off" with a
  "Turn camera back on" button.
- Demo mode (no backend session) shows no consent panel and runs no camera.

### 2. Self-view and status

- A small mirrored video in a corner of the interview page, with a status line:
  "Face detected", "No face", "More than one face", "Facing away", or
  "Camera off". It must not cover the question, answer fields or buttons, and
  must fit the coding split layout.
- When a flag is raised, the candidate sees a short non-blocking notice ("No
  face detected for a few seconds. This has been recorded.").
- The stream stops when the interview finishes or the page unmounts.

### 3. Detection and events

- MediaPipe `FaceDetector`, running mode `VIDEO`, BlazeFace short-range model,
  about once per second on the current video frame. Detection must not block
  typing.
- A small state machine turns per-frame results into events:
  - no face for at least 3 s → `NO_FACE_DETECTED` with `duration_ms` = the full
    time without a face, sent when the face returns (or at flush/finish if it
    has not);
  - two or more faces for at least 2 s → `MULTIPLE_FACES_DETECTED` with
    `details_json.faces` and `duration_ms`;
  - one face turned well away (yaw estimated from the keypoints) for at least
    3 s → `FACE_AWAY` with `duration_ms`.
  The thresholds are constants in one place. A face that reappears for less
  than about 1 s does not end an absence (no flicker splitting one absence into
  many events).
- Builder's call: on finish, any open absence, multi-face or facing-away spell is
  closed into the queue before the existing `flushIntegrityEvents()` that runs
  ahead of `submitAssessmentForReport` (`interview/page.tsx` finish handler), so
  it is not lost to the server's in-progress-only rule.
- Events go through the existing `recordIntegrityEvent` queue and batch
  endpoint. Severities stay server-assigned. No new event types.
- `details_json` carries only numbers and short labels (counts, durations,
  reason). Never pixels, landmarks lists, or images.

### 4. Serving the model offline

- The WASM runtime files and the `blaze_face_short_range.tflite` model are served
  from the app (under `public/`), not from a CDN, so the demo works without
  internet. The model is downloaded once from Google's official MediaPipe model
  storage (`storage.googleapis.com/mediapipe-models`) during the build of this
  feature. The owner approved this download and the `npm install` of
  `@mediapipe/tasks-vision` 1.3.0 (2026-12-05).
- They load only on the interview page, after the consent panel's "Turn on
  camera", so other pages stay as fast as today.

### 5. Copy-paste blocking

- Every answer `<textarea>`: `paste` and `drop` are prevented; the attempt is
  recorded as `PASTE_ATTEMPT` with `pasted_chars` (attempted length) and
  `blocked: true`; a short notice says "Pasting is disabled during the
  assessment."
- Copy and cut of the question content (question text, guidance, examples,
  starter description) are prevented and recorded as `COPY_ATTEMPT` with
  `blocked: true`. Copying the candidate's own answer text and the code runner's
  output or error text stays allowed and unrecorded (builder's call: these are
  the candidate's own work).
- The existing window-level paste listener must not double-record an attempt the
  field handler already recorded.
- Right-click stays allowed and recorded as today (the paste it might lead to is
  blocked anyway).
- Owner decision: blocked attempts keep today's severities and weights
  (`PASTE_ATTEMPT` medium, 4 points; `COPY_ATTEMPT` low, 1 point). A blocked
  attempt still shows intent: one slip costs nothing on the verified score,
  repeated tries do (3 blocked pastes: integrity 88, 3 points; 6: integrity 74,
  8 points).
- The server's `PASTE_HEAVY` check stays as a backstop: it now counts only
  pastes that were not blocked (`blocked` absent or false), so blocked attempts
  do not inflate the paste share.
- Applies in `"backend"` mode, the same as the other integrity listeners.

### 6. Score cap

- In `summarize_integrity_events`: if the session has any `CAMERA_DENIED` event,
  `integrity_score = min(score, 80)`. Risk level is computed after the cap. The
  cap stays for the whole session even if the camera later comes back on (the
  camera was off for part of it); there is no "recovered" path.
  `penalty_breakdown` gains `camera_off_cap: true` when the cap lowered the
  score.
- Summary wording: when the cap applies, `summary` includes "The camera was off
  for part or all of this assessment."
- The summary text for an empty event list ("No suspicious browser or webcam
  integrity events were recorded.") is unchanged.

### 7. Report display

- Candidate results page and recruiter candidate report: an "Integrity flags"
  list built from `integrity_summary.events_by_type` (or `strongest_flags`),
  with plain labels ("Camera off", "No face visible", "More than one face",
  "Facing away from screen", "Paste blocked", "Copy blocked", "Left the tab",
  "Window lost focus", "Inactive for a minute", and the existing server-side
  labels), a count each, and the existing "evidence for review, not proof"
  framing. Server-side evidence stays where it is.
- Old reports without these fields render as today.
- Builder's call on pages: the student results page
  (`student/results/page.tsx`, which already reads `report_json.integrity_summary`)
  and the recruiter's candidate report page (`company/candidate/report/page.tsx`).
  If the recruiter's report response does not carry `integrity_summary`, the
  backend adds the counts by type only (no timestamps or details), keeping the
  existing recruiter anonymity rules. The post-mortem page is unchanged.

### 8. Docs

- `AGENTS.md`: the webcam rule becomes "Webcam face check is approved: on-device
  detection, events only; never store or send video, frames or images."
- `docs/fyp/THESIS_DRAFT.md`, `docs/fyp/DEFENSE_DECK.md`, `docs/fyp/TRACEABILITY.md`,
  `backend/README.md`: camera moves from future work to built, with the limits
  below.
- A short `docs/INTEGRITY.md`: what is checked, what is stored, how the score
  and cap work, the limits, and the demo script (below).

## Success targets

- Camera on, candidate leaves frame for about 6 s: one `NO_FACE_DETECTED` with
  `duration_ms` of about 6000; status and notice shown.
- Second person in frame for about 3 s: one `MULTIPLE_FACES_DETECTED`.
- Head turned well away for about 4 s: one `FACE_AWAY`.
- Glancing down for 1-2 s: no event.
- Camera refused: interview continues, integrity <= 80, report says camera off,
  verified score 3 points lower than the same session with the camera on
  (other events equal).
- Paste into each answer field and drop of text: blocked, notice shown, one
  `PASTE_ATTEMPT` with `blocked: true` per attempt (subject to the 2 s dedupe).
- Copy of the question text: blocked and recorded; copy of own answer: allowed.
- Network check during an interview with the camera on: no request carries an
  image or frame; only the integrity batch JSON.
- Other pages load no MediaPipe files.
- All existing tests pass; new tests cover the cap, the `PASTE_HEAVY` change and
  the detection state machine.

## Verification

- Backend: pytest for the cap, risk level after cap, summary wording,
  `penalty_breakdown.camera_off_cap`, and `PASTE_HEAVY` ignoring blocked pastes.
- Frontend: the detection state machine and yaw estimate are pure functions,
  tested without a camera. Playwright covers the consent panel, "Continue
  without camera" recording `CAMERA_DENIED`, paste blocking and copy blocking,
  and the report flag list. A plain grey canvas stream stands in for the camera
  to check the "No face" path end to end; Chromium's fake camera shows a face in
  its test pattern about half the time.
- Builder's call: the multi-face and facing-away paths are covered by the
  unit-tested state machine plus the owner's hand check; Chromium's fake camera
  cannot produce them.
- A real face cannot be tested by the builder. The owner runs a short hand check
  on the demo laptop's camera (the demo script below) before the demo.

## Demo script (for docs/INTEGRITY.md)

1. Start an interview; the consent panel appears; turn on the camera.
2. Lean out of frame for 5 s; the status changes and a notice appears.
3. Bring a second person into frame for 3 s.
4. Try to paste into the answer box; it is blocked with a notice.
5. Try to copy the question text; it is blocked.
6. Finish; open the report; the flags are listed with counts and the integrity
   score reflects them.
7. Optional: a second account that clicks "Continue without camera" shows
   "Camera off" and integrity at most 80.
Demo accounts must type different answers from each other, or the similarity
check correctly flags them.

## Constraints

- Work on branch phase-10-docs in D:/fyp-frontend; commit, never push.
- Never read or print `backend/.env` or any secret.
- Default pytest suite stays network-free and green (1011 passing today).
- No raw video, frames or images stored or sent, anywhere.
- New dependency limited to `@mediapipe/tasks-vision`.
- `NEXT_PUBLIC_DEMO_FALLBACK` stays false.

## Known limits (to state honestly in the docs)

- A modified browser or client can skip the camera and browser checks; the
  absence of camera flags is not proof the camera was on. Server-side checks
  still run.
- The camera cannot see a second screen, a phone below the camera, or someone
  off-camera speaking.
- Detection quality drops in poor light; thresholds favour missing a brief
  event over flagging normal behaviour.
- Blocking covers paste, drop and copy in the page; it does not stop typing from
  another device or OS-level tools.

## Left to the builder

Exact yaw threshold and how it is computed from the keypoints, exact layout of
the self-view and consent panel within the existing design system, whether the
MediaPipe WASM files are copied from `node_modules` by a script or committed,
how the detection loop is scheduled, test file layout, and the exact label
wording beyond the list above.
