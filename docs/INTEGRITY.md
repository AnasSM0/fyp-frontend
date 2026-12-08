# Integrity: camera face check and copy-paste blocking

This page records what the interview checks while a candidate answers, what is stored, how the integrity score and the camera cap work, and where the checks fall short. It describes what is built. The spec is `docs/superpowers/specs/2026-12-05-integrity-camera-paste-design.md`.

## Summary

- During an interview the browser records tab switches, lost focus, inactivity, and paste, drop, copy and cut attempts. The camera, if the candidate allows it, checks that one face is visible and facing the screen.
- The face check runs on the candidate's device. No video, frame, image or face point is sent or stored. Only the event type, a count and a duration are sent.
- Paste and drop are blocked in every answer field. Copy and cut are blocked everywhere on the interview page except the answer fields and the code runner output. Each blocked attempt is recorded and the candidate sees a notice.
- A candidate may continue without the camera. That is recorded as "Camera off" and caps the integrity score at 80.
- Both reports list the browser and camera flags with counts. They are evidence for review, not proof.
- This is not a lockdown browser. Only the face check with a fake camera was tested by the builder (see Known limits).

## What is checked

Browser events (code: `src/lib/use-integrity-events.ts`, `src/app/dashboard/student/interview/page.tsx`):

- Tab hidden, window blur, 60 seconds without input.
- Paste, drop, copy, cut and right-click.
- Events are queued and sent in batches every 7 seconds. An identical repeated blocked event within 3 seconds is logged once.

Camera (code: `src/lib/face-check/face-tracker.ts`, `src/lib/face-check/use-face-check.ts`):

- MediaPipe Face Detector (BlazeFace short-range model), `@mediapipe/tasks-vision` 1.3.0, run in the browser. The runtime and model are served by the app itself from `/mediapipe/wasm` and `/mediapipe/models/blaze_face_short_range.tflite`, so the demo needs no internet. `scripts/copy-mediapipe-assets.mjs` copies the runtime from `node_modules` on install, dev and build.
- One check per second.
- Only faces whose box is at least 40% of the largest face's box area count (`primaryFaces`, booth on or off), so people standing behind the candidate are ignored. Booth hand check: stand a second person well behind the candidate and confirm no "More than one face" status appears; a person right beside the candidate still does.
- The thresholds are in `FACE_THRESHOLDS`:

| Event | Raised when | Severity (server) |
|---|---|---|
| `NO_FACE_DETECTED` | no face for 3 s | medium |
| `MULTIPLE_FACES_DETECTED` | more than one face for 2 s | high |
| `FACE_AWAY` | face turned away for 3 s (yaw ratio 0.35) | medium |
| `CAMERA_DENIED` | camera declined, refused, missing, busy, model failed, or stopped | high |

- A face that comes back for less than 1 s (grace) does not end the event. A gap in readings longer than 5 s ends it. The event carries the full duration and is sent when the face returns or when the interview is finished.
- `CAMERA_DENIED` carries a reason: `declined`, `denied`, `no_device`, `in_use`, `model_failed` or `stopped`.

Copy and paste blocking:

- Paste and drop are blocked in all answer fields and recorded as `PASTE_ATTEMPT` with `blocked: true`. The notice reads "Pasting is disabled during the assessment."
- Copy and cut are blocked anywhere on the interview page, including a whole-page select-all (Ctrl+A) copy, and recorded as `COPY_ATTEMPT` with `blocked: true`. The notice reads "Copying the question is disabled during the assessment."
- The candidate's own answer and the code runner output stay copyable and are not recorded.
- Right-click is allowed and recorded, as before.

Server checks (`backend/app/services/integrity_analysis_service.py`) are unchanged: answer speed, paste share, code similarity across candidates, AI-style writing. One change: a blocked paste does not count toward `PASTE_HEAVY`, because its text never reached the answer.

## Interview screen

- A "Camera check" dialog opens before the first question. It explains that the check runs on the device and that only events are recorded. The buttons are "Turn on camera" and "Continue without camera".
- "Continue without camera" stays available while the camera is starting, so a camera that never answers cannot block the interview.
- The question timer starts after the choice, so time on the dialog does not count as answer time.
- With the camera on, a small mirrored self-view with a status line ("Face detected", "No face", "More than one face", "Facing away") sits in a bottom-right bar of the page. It does not cover the question or the answer fields. A short notice appears when a flag is raised, for example "No face detected for a few seconds. This has been recorded."
- If the camera stops during the interview, `CAMERA_DENIED` with reason `stopped` is recorded. The self-view shows "Camera off" and a "Turn camera back on" button.
- When "Finish Assessment" is clicked, any open spell is recorded and detection pauses while the report is graded, so no notice or event appears after Finish. If the finish fails and the candidate stays on the page, detection starts again. A successful finish leaves the page and releases the camera.
- On a reload of an in-progress session the dialog shows again.

## What is stored

Stored per event: session id, event type, severity (set by the server, never the client), a timestamp, a duration in milliseconds, and a small `details_json` with counts or short labels (for example `reason`, `faces`, `pasted_chars`, `blocked`).

Never stored and never sent: video, frames, images, face landmarks, or any biometric data. No identity check is made. The recruiter report gets only counts by event type (`integrity_flags`), not timestamps or details.

## The score

Source: `backend/app/services/integrity_service.py` (`summarize_integrity_events`) and `scoring_service.py` (`integrity_penalty`).

The integrity score starts at 100.

| Part | Rule |
|---|---|
| Severity weights | low 1, medium 4, high 10 per event |
| Caps per severity | low 5, medium 20, high 40 |
| Repeat penalty | for a type seen more than 3 times, 25% of that type's weight, rounded up; at most 10 in total |
| Duration penalty | for `NO_FACE_DETECTED`, `FACE_AWAY`, `LONG_INACTIVITY`, `WINDOW_BLUR`, `TAB_HIDDEN`: 1 point per full 30 s beyond the first 10 s of one event; at most 15 in total |
| Camera cap | if the session has any `CAMERA_DENIED`, the score is at most 80 (`CAMERA_OFF_INTEGRITY_CAP`). The risk level is worked out after the cap. |

Risk level: 95 and above clean, 85 and above low, 70 and above moderate, otherwise high.

Verified-score penalty by integrity score: below 60 is 15, below 75 is 8, below 90 is 3, otherwise 0.

The cap stays for the whole session, even if the camera comes back on. Whenever the session has any `CAMERA_DENIED`, the summary adds "The camera was off for part or all of this assessment.", even when the score was already at or below 80. `penalty_breakdown.camera_off_cap` is true only when the cap actually lowered the score.

Each `CAMERA_DENIED` reason except `stopped` is stored at most once per session, so reloading and declining again does not stack penalties. The server also drops the same event type within 2 seconds.

### Worked examples

| Session | Calculation | Integrity | Risk | Verified-score penalty |
|---|---|---|---|---|
| Camera refused, nothing else | 1 high event: 100 - 10 = 90, capped to 80 | 80 | moderate | 3 |
| 3 blocked pastes | 3 medium: 100 - 12 | 88 | low | 3 |
| 6 blocked pastes | 6 medium: 24 capped to 20; repeat penalty ceil(24 x 0.25) = 6; 100 - 20 - 6 | 74 | moderate | 8 |
| Camera refused and 3 blocked pastes | 100 - 10 - 12 = 78; below the cap, so no change | 78 | moderate | 3 |
| One 6 s absence from the frame | 1 medium: 100 - 4; no duration penalty (6 s is under 10 s) | 96 | clean | 0 |

The pastes in these examples are more than 2 seconds apart. Two pastes inside 2 seconds count as one.

## Known limits

Limits that apply to the design:

- A modified browser or client can skip the camera and browser checks. No camera flag is not proof the camera was on. Server-side checks still run.
- The camera cannot see a second screen, a phone below the camera, or someone speaking off-camera.
- Detection is weaker in poor light. The thresholds favour missing a short event over flagging normal behaviour.
- Blocking covers paste, drop and copy inside the page. It does not stop typing from another device or OS-level tools.
- Signals are heuristics. No false-positive study was done.

Limits found while building:

- The face check was tested only with Chromium's fake camera (a moving test pattern) and a plain grey canvas stream, never a real face. The detector reports a face in the fake camera's pattern about half the time, so only the canvas stream is used to test "no face". "Face detected", two faces and facing away have not been tested with a real camera. The owner needs to hand check them (list below). The state machine is unit tested without a camera.
- The `no_device` and `in_use` paths are mapped in code but have not been tested.
- An identical repeated blocked event within 3 seconds is logged once.
- In the frontend's demo-fallback mode (`NEXT_PUBLIC_DEMO_FALLBACK=true`) the blocking works but nothing is recorded, because there is no backend session.
- The yaw threshold (0.35) and the other thresholds were set by the builder and not tuned on real data.

## Demo script

Before the demo:

- Open the app on `localhost` or over `https`, never on a plain-http LAN address such as `http://192.168.x.x:3000`. The browser only allows the camera in a secure context; otherwise every session records `CAMERA_DENIED` with reason `no_device` and is capped at 80.
- Close every other app that holds the webcam (OBS, Teams, Zoom, the Windows Camera app). On Windows a busy camera fails with `NotReadableError`, which is recorded as `in_use` and also caps the score at 80.

1. Start an interview. The "Camera check" dialog appears. Choose "Turn on camera".
2. Lean out of the frame for 5 seconds. The status changes to "No face" and a notice appears.
3. Bring a second person into the frame for 3 seconds. The status shows "More than one face".
4. Try to paste into the answer box. It is blocked with a notice.
5. Try to copy the question text. It is blocked with a notice.
6. Finish and open the results page. The flags are listed with counts and the integrity score reflects them.
7. Optional: a second account chooses "Continue without camera". The report shows "Camera off" and an integrity score of at most 80.

Demo accounts must type different answers from each other, or the code similarity check correctly flags them (a 15-point penalty was seen in rehearsal for this reason).

## Owner hand-check list

Run on the demo laptop's real camera before the demo. Tick each one.

- [ ] Face in frame: status reads "Face detected".
- [ ] Lean out of frame for 5 s: "No face" and a notice; the report lists "No face visible".
- [ ] A second person in frame for 3 s: "More than one face" and a notice; the report lists "More than one face".
- [ ] Turn the head away for 4 s: "Facing away" and a notice; the report lists "Facing away from screen".
- [ ] Point the camera at an empty frame with a busy background (shelves, posters) for 5 s: "No face" and a notice. If it reads "Face detected", the detector is seeing a face in the background; move or plain the background before the demo.
- [ ] Glance down for 1 to 2 s: no notice and no event. The status line may flicker; that is expected.
- [ ] Paste into each answer field: blocked, notice shown, report lists "Paste attempt".
- [ ] Copy the question text: blocked, notice shown, report lists "Copy attempt".
- [ ] Click the page outside the answer fields, press Ctrl+A then Ctrl+C: blocked, notice shown.
- [ ] Copy your own answer and the code runner output: allowed.
- [ ] Choose "Continue without camera": report shows "Camera off" and the camera note; integrity at most 80.
- [ ] Network tab during an interview with the camera on: only the integrity batch JSON is sent, no image or frame.

## How to run the tests

Backend, from `backend/` (network-free):

```
.venv/Scripts/python -m pytest tests/test_integrity_camera.py -q
```

Face tracker unit tests, no browser or backend needed (run from the repository root):

```
npx playwright test e2e/unit/face-tracker.spec.ts
```

Interview and report UI tests need the frontend running. `e2e/ui/integrity.spec.ts` also needs the backend API (it skips without it); it uses Chromium's fake camera for the real camera path (launched with `--disable-gpu`: with the GPU on, the fake camera's track ends within a second of starting), and a plain grey canvas stream where a test needs "no face" for certain or must end the camera on cue. Neither shows a real face. `e2e/ui/integrity-report.spec.ts` mocks both APIs and needs only the frontend.

```
npx playwright test -c playwright.ui.config.ts e2e/ui/integrity.spec.ts e2e/ui/integrity-report.spec.ts
```
