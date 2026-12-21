import { APIRequestContext, chromium, devices, expect, Page, test } from "@playwright/test";
import {
  API_BASE,
  apiCall,
  backendAvailable,
  demoLogin,
  expectCleanScreen,
  passCameraConsent,
  signInFreshCandidate,
  UI_BASE,
} from "./helpers";

/**
 * The camera face check in the interview, against the live API. Each test signs up
 * a fresh candidate, starts a session over the API and opens it in the browser.
 * Two cameras stand in for a real one, and neither shows a real face:
 * - Chromium's fake camera, for the real getUserMedia path (permission, stop, restart).
 *   The detector reads a face in its moving test pattern about half the time, so those
 *   tests accept any detection status.
 * - A plain grey canvas stream (`useCanvasCamera`), when a test needs "No face" for sure
 *   or must end the camera on cue.
 */

type Question = { id: string; execution_supported: boolean; objective_options?: Array<{ id: string }> | null };
type SessionDetail = { session: { id: string }; current_question: Question | null };
type IntegrityEvent = { event_type: string; details_json: Record<string, unknown>; duration_ms: number };
type IntegritySummary = { integrity_score: number; risk_level: string };

/**
 * Runs a camera test in its own browser with Chromium's fake camera. Full Chromium
 * (new headless): the headless shell Playwright uses by default has no camera at all
 * (NotSupportedError). --disable-gpu: with the GPU on (Chromium 159, Windows), the fake
 * camera's track ends about 0.3 s after it starts, the picture stays 2x2 and the device
 * is then "not found" until the browser closes; without the GPU it streams 640x480 and
 * can be reopened. A browser per test keeps tests apart. Without the camera permission
 * (and without --use-fake-ui-for-media-stream) the browser refuses it.
 */
async function withFakeCamera(permissions: string[], run: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({
    channel: "chromium",
    args: ["--use-fake-device-for-media-stream", "--disable-gpu"],
  });
  try {
    const context = await browser.newContext({ ...devices["Desktop Chrome"], baseURL: UI_BASE, permissions });
    await run(await context.newPage());
  } finally {
    await browser.close();
  }
}

test.beforeEach(async () => {
  test.skip(!(await backendAvailable()), "needs the HirdUp API");
});

/**
 * Opens a new session in the interview page. `want` picks the first question shown:
 * "text" answers multiple-choice questions over the API until one with a text box
 * comes up; "coding" until a coding question that runs code (the split layout);
 * "none" answers every question, so the page offers "Finish Assessment".
 */
async function startInterview(
  page: Page,
  request: APIRequestContext,
  want: "any" | "text" | "coding" | "none" = "text"
): Promise<{ sessionId: string; token: string }> {
  await demoLogin(page, "candidate");
  const token = await signInFreshCandidate(page, request, "integrity-e2e");
  let detail = await apiCall<SessionDetail>(request, token, "POST", "/assessments/sessions", { force_new: true });
  const sessionId = detail.session.id;
  const done = (question: Question | null) =>
    !question ||
    (want === "none" ? false : want === "any") ||
    (want === "text" && !question.objective_options?.length) ||
    (want === "coding" && question.execution_supported);
  for (let step = 0; step < 30 && !done(detail.current_question); step++) {
    const question = detail.current_question as Question;
    const option = question.objective_options?.[0];
    await apiCall(request, token, "POST", `/assessments/sessions/${sessionId}/answers`, {
      assessment_question_id: question.id,
      answer_text: option ? null : "I would state my assumptions, walk through the approach and its tradeoffs, and check edge cases.",
      selected_option_id: option?.id ?? null,
      duration_seconds: 30,
      metadata: { source: "e2e" },
    });
    detail = await apiCall<SessionDetail>(request, token, "GET", `/assessments/sessions/${sessionId}`);
  }
  if (want === "none") expect(detail.current_question, "every question answered").toBeNull();
  else expect(done(detail.current_question) && detail.current_question, `no ${want} question came up`).toBeTruthy();
  await page.goto(`/dashboard/student/interview?sessionId=${encodeURIComponent(sessionId)}`);
  return { sessionId, token };
}

function integrityEvents(request: APIRequestContext, token: string, sessionId: string) {
  return apiCall<IntegrityEvent[]>(request, token, "GET", `/integrity/sessions/${sessionId}`);
}

async function cameraDenied(request: APIRequestContext, token: string, sessionId: string): Promise<string[]> {
  const events = await integrityEvents(request, token, sessionId);
  return events.filter((e) => e.event_type === "CAMERA_DENIED").map((e) => String(e.details_json.reason));
}

const consentDialog = (page: Page) => page.getByRole("dialog", { name: "Camera check" });
const selfView = (page: Page) => page.getByTestId("camera-self-view");
const answerBox = (page: Page) =>
  page.getByRole("textbox", { name: "Your Answer" }).or(page.getByRole("textbox", { name: "Approach note" })).first();

/** The self-view's track state and picture width: detection must run on a live camera, not a dead one's last frame. */
const selfViewTrack = (page: Page) =>
  page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Camera self-view"]');
    const track = (video?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    return { readyState: track?.readyState ?? null, width: video?.videoWidth ?? 0 };
  });

/**
 * Replaces the camera with a live grey canvas stream that never shows a face. Counts
 * camera requests and track stops and keeps the last track, so a test can end it.
 */
async function useCanvasCamera(page: Page) {
  await page.addInitScript(() => {
    const state = window as Window & { __cameraRequests?: number; __trackStops?: number; __lastTrack?: MediaStreamTrack };
    state.__cameraRequests = 0;
    state.__trackStops = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      state.__cameraRequests! += 1;
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 240;
      const context = canvas.getContext("2d")!;
      const paint = () => {
        context.fillStyle = "#808080";
        context.fillRect(0, 0, canvas.width, canvas.height);
      };
      paint();
      const painter = window.setInterval(paint, 100);
      const stream = canvas.captureStream(10);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          state.__trackStops! += 1;
          window.clearInterval(painter);
          stop();
        };
      }
      state.__lastTrack = stream.getVideoTracks()[0];
      return stream;
    };
  });
}

const cameraRequests = (page: Page) =>
  page.evaluate(() => (window as Window & { __cameraRequests?: number }).__cameraRequests ?? 0);
const trackStops = (page: Page) => page.evaluate(() => (window as Window & { __trackStops?: number }).__trackStops ?? 0);

/** Any status the detection loop shows: it has read at least one frame. */
const DETECTION_STATUS = /^(Face detected|No face|More than one face|Facing away)$/;

/** Collects every /mediapipe/ request the page makes. */
function watchFaceModel(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/mediapipe/")) urls.push(req.url());
  });
  return urls;
}

/** The answer box takes real typing: nothing covers it and the page is not stalled. */
async function expectAnswerBoxTypes(page: Page) {
  const box = answerBox(page);
  await box.click();
  await page.keyboard.type("still typing");
  await expect(box).toHaveValue(/still typing/);
}

/** The self-view sits outside the header and the question/answer area, so it covers nothing in them. */
async function expectSelfViewClear(page: Page) {
  const view = await selfView(page).boundingBox();
  expect(view, "self-view is on screen").not.toBeNull();
  const viewport = page.viewportSize();
  expect(view!.x + view!.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect(view!.y + view!.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  for (const region of [page.locator("main"), page.locator("header").first()]) {
    const box = await region.boundingBox();
    if (!box) continue;
    const overlaps =
      view!.x < box.x + box.width && box.x < view!.x + view!.width && view!.y < box.y + box.height && box.y < view!.y + view!.height;
    expect(overlaps, "self-view overlaps the interview").toBe(false);
  }
}

test("continue without camera records camera off", async ({ page, request }) => {
  const faceModel = watchFaceModel(page);
  const { sessionId, token } = await startInterview(page, request);
  await expect(consentDialog(page)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeDisabled();
  await consentDialog(page).getByRole("button", { name: "Continue without camera" }).click();
  await expect(consentDialog(page)).toHaveCount(0);
  await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible();
  await expect(selfView(page).getByRole("button", { name: "Turn camera back on" })).toBeVisible();

  await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["declined"]);
  const summary = await apiCall<IntegritySummary>(request, token, "GET", `/integrity/sessions/${sessionId}/summary`);
  expect(summary.integrity_score).toBeLessThanOrEqual(80);
  expect(faceModel, "no face model without the camera").toEqual([]);

  await expectAnswerBoxTypes(page);
  for (const width of [1440, 375]) {
    await expectCleanScreen(page, { width });
    await expectSelfViewClear(page);
  }
});

test("reload does not stack camera off", async ({ page, request }) => {
  const { sessionId, token } = await startInterview(page, request);
  await passCameraConsent(page, "without");
  await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["declined"]);

  await page.reload();
  await expect(consentDialog(page)).toBeVisible({ timeout: 90_000 });
  const resent = page.waitForRequest(
    (req) => req.url().includes("/integrity/events/batch") && (req.postData() ?? "").includes("CAMERA_DENIED"),
    { timeout: 20_000 }
  );
  await consentDialog(page).getByRole("button", { name: "Continue without camera" }).click();
  await (await resent).response();
  expect(await cameraDenied(request, token, sessionId)).toEqual(["declined"]);
});

test("self-view stays clear of the coding layout", async ({ page, request }) => {
  await startInterview(page, request, "coding");
  await passCameraConsent(page, "without");
  await expect(page.getByRole("textbox", { name: "Code answer editor" })).toBeVisible({ timeout: 60_000 });
  for (const width of [1440, 375]) {
    await expectCleanScreen(page, { width });
    await expectSelfViewClear(page);
  }
});

test("a camera that never answers does not block the interview", async ({ page, request }) => {
  // An ignored permission prompt or a hung driver: getUserMedia never settles.
  await page.addInitScript(() => {
    const state = window as Window & { __cameraRequests?: number };
    state.__cameraRequests = 0;
    navigator.mediaDevices.getUserMedia = () => {
      state.__cameraRequests! += 1;
      return new Promise<MediaStream>(() => {});
    };
  });
  const cameraRequests = () => page.evaluate(() => (window as Window & { __cameraRequests?: number }).__cameraRequests);
  const { sessionId, token } = await startInterview(page, request);
  const dialog = consentDialog(page);
  await dialog.getByRole("button", { name: "Turn on camera" }).click();
  await expect(dialog.getByRole("button", { name: "Starting camera..." })).toBeDisabled();
  const decline = dialog.getByRole("button", { name: "Continue without camera" });
  await expect(decline).toBeEnabled();
  // Focus stays in the dialog, on the button that still works.
  await expect(decline).toBeFocused();
  await decline.click();
  await expect(dialog).toHaveCount(0);
  await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible();
  await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["declined"]);

  // The interview goes on: an answer can be submitted.
  const answered = async () =>
    (await apiCall<{ answers: unknown[] }>(request, token, "GET", `/assessments/sessions/${sessionId}`)).answers.length;
  const before = await answered();
  await expectAnswerBoxTypes(page);
  await page.keyboard.type(" and an answer long enough to submit for this question.");
  await page.getByRole("button", { name: "Submit Answer" }).click();
  await expect.poll(answered, { timeout: 30_000 }).toBe(before + 1);

  // The stuck start no longer holds the camera: "Turn camera back on" asks again.
  expect(await cameraRequests()).toBe(1);
  await selfView(page).getByRole("button", { name: "Turn camera back on" }).click();
  await expect.poll(cameraRequests).toBe(2);
  expect(await cameraDenied(request, token, sessionId)).toEqual(["declined"]);
});

const FACE_NOTICE = "No face detected for a few seconds. This has been recorded.";
const PASTE_NOTICE = "Pasting is disabled during the assessment.";
const COPY_NOTICE = "Copying the question is disabled during the assessment.";
const SENTINEL = "SENTINEL-clipboard-text-4711";

/** Every answer textarea the current question shows: written answer, approach note, code editor. */
function answerFields(page: Page): Array<{ name: string; locator: ReturnType<Page["locator"]> }> {
  return [
    { name: "written_answer", locator: page.locator("#written-answer") },
    { name: "approach_note", locator: page.locator("#approach-note") },
    { name: "code_answer", locator: page.getByRole("textbox", { name: "Code answer editor" }) },
  ];
}

async function setClipboard(page: Page, text: string) {
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
}

const readClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function pasteAttempts(request: APIRequestContext, token: string, sessionId: string) {
  return (await integrityEvents(request, token, sessionId)).filter((e) => e.event_type === "PASTE_ATTEMPT");
}

async function expectPasteBlocked(
  page: Page,
  request: APIRequestContext,
  token: string,
  sessionId: string,
  fields: ReturnType<typeof answerFields>
) {
  let checked = 0;
  for (const { name, locator } of fields) {
    if (!(await locator.isVisible())) continue;
    checked += 1;
    await locator.click();
    await setClipboard(page, SENTINEL);
    const before = await locator.inputValue();
    await page.keyboard.press("Control+V");
    await expect(page.getByRole("status").filter({ hasText: PASTE_NOTICE })).toBeVisible();
    expect(await locator.inputValue(), `${name} took the paste`).toBe(before);
    await expect
      .poll(
        async () =>
          (await pasteAttempts(request, token, sessionId)).some(
            (e) =>
              e.details_json.blocked === true &&
              e.details_json.field === name &&
              e.details_json.pasted_chars === SENTINEL.length
          ),
        { timeout: 20_000 }
      )
      .toBe(true);
    // Let the 4 s notice go, so the next field proves its own.
    await expect(page.getByText(PASTE_NOTICE)).toHaveCount(0, { timeout: 10_000 });
  }
  expect(checked, "at least one answer field").toBeGreaterThan(0);
}

test.describe("paste, drop and copy", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("paste is blocked in every answer field", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "text");
    await passCameraConsent(page, "without");
    await expect(answerBox(page).or(page.getByRole("textbox", { name: "Code answer editor" })).first()).toBeVisible({ timeout: 60_000 });
    await expectPasteBlocked(page, request, token, sessionId, answerFields(page));
  });

  test("paste is blocked in the approach note and the code editor", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "coding");
    await passCameraConsent(page, "without");
    await expect(page.getByRole("textbox", { name: "Code answer editor" })).toBeVisible({ timeout: 60_000 });
    const fields = answerFields(page).filter((f) => f.name !== "written_answer");
    await expect(fields[0].locator).toBeVisible();
    await expectPasteBlocked(page, request, token, sessionId, fields);
  });

  test("drop is blocked", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "text");
    await passCameraConsent(page, "without");
    const box = answerBox(page);
    await expect(box).toBeVisible({ timeout: 60_000 });
    const before = await box.inputValue();
    const dropped = "dropped text that must not appear";
    const dataTransfer = await page.evaluateHandle((text) => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", text);
      return transfer;
    }, dropped);
    await box.dispatchEvent("drop", { dataTransfer });
    await expect(page.getByRole("status").filter({ hasText: PASTE_NOTICE })).toBeVisible();
    expect(await box.inputValue()).toBe(before);
    await expect
      .poll(
        async () =>
          (await pasteAttempts(request, token, sessionId)).some(
            (e) => e.details_json.blocked === true && e.details_json.source === "drop" && e.details_json.pasted_chars === dropped.length
          ),
        { timeout: 20_000 }
      )
      .toBe(true);
  });

  test("copying the question is blocked", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "text");
    await passCameraConsent(page, "without");
    const detail = await apiCall<SessionDetail & { current_question: { question_text: string } }>(
      request, token, "GET", `/assessments/sessions/${sessionId}`
    );
    const question = page.getByText(detail.current_question.question_text, { exact: true }).filter({ visible: true }).first();
    await expect(question).toBeVisible({ timeout: 60_000 });
    await setClipboard(page, SENTINEL);
    await question.click({ clickCount: 3 });
    await page.keyboard.press("Control+C");
    await expect(page.getByRole("status").filter({ hasText: COPY_NOTICE })).toBeVisible();
    expect(await readClipboard(page)).toBe(SENTINEL);
    await expect
      .poll(
        async () =>
          (await integrityEvents(request, token, sessionId)).filter(
            (e) => e.event_type === "COPY_ATTEMPT" && e.details_json.blocked === true
          ).length,
        { timeout: 20_000 }
      )
      .toBe(1);
  });

  test("select-all copy of the whole page is blocked", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "text");
    await passCameraConsent(page, "without");
    const detail = await apiCall<SessionDetail & { current_question: { question_text: string } }>(
      request, token, "GET", `/assessments/sessions/${sessionId}`
    );
    const question = page.getByText(detail.current_question.question_text, { exact: true }).filter({ visible: true }).first();
    await expect(question).toBeVisible({ timeout: 60_000 });
    await setClipboard(page, SENTINEL);
    // Click the page, not a field, so Ctrl+A selects the whole page from the header down.
    await question.click();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
    await page.keyboard.press("Control+A");
    const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "");
    expect(selected, "the selection covers the question").toContain(detail.current_question.question_text.slice(0, 40));
    await page.keyboard.press("Control+C");
    await expect(page.getByRole("status").filter({ hasText: COPY_NOTICE })).toBeVisible();
    expect(await readClipboard(page)).toBe(SENTINEL);
    await expect
      .poll(
        async () =>
          (await integrityEvents(request, token, sessionId)).filter((e) => e.event_type === "COPY_ATTEMPT").map((e) => e.details_json.blocked),
        { timeout: 20_000 }
      )
      .toEqual([true]);
  });

  test("copying own answer is allowed", async ({ page, request }) => {
    const { sessionId, token } = await startInterview(page, request, "text");
    await passCameraConsent(page, "without");
    const box = answerBox(page);
    await expect(box).toBeVisible({ timeout: 60_000 });
    await setClipboard(page, SENTINEL);
    await box.click();
    await page.keyboard.type("my own words");
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Control+C");
    await expect.poll(() => readClipboard(page)).toBe("my own words");
    await expect(page.getByText(COPY_NOTICE)).toHaveCount(0);
    // Give the 7 s batch time to go out, then expect no copy event at all.
    await page.waitForTimeout(8_000);
    await page.goto("/dashboard/student");
    await page.waitForTimeout(1_000);
    const events = await integrityEvents(request, token, sessionId);
    expect(events.filter((e) => e.event_type === "COPY_ATTEMPT")).toEqual([]);
  });
});

test.describe("with a fake camera", () => {
  test("a camera that shows no face records it", ({ request }) => withFakeCamera(["camera"], async (page) => {
    await useCanvasCamera(page);
    const badBodies: string[] = [];
    page.on("request", (req) => {
      if (!req.url().startsWith(API_BASE)) return;
      const body = req.postData();
      if (body === null) return;
      const type = req.headers()["content-type"] ?? "";
      if (!type.includes("application/json") || body.includes("data:image")) badBodies.push(`${req.method()} ${req.url()} ${type}`);
    });
    const { sessionId, token } = await startInterview(page, request);
    await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
    await expect(consentDialog(page)).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByLabel("Camera self-view")).toBeVisible();
    await expect(selfView(page).getByText("No face", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("No face detected for a few seconds. This has been recorded.")).toBeVisible({ timeout: 15_000 });
    expect(await selfViewTrack(page), "the camera is still streaming").toEqual({ readyState: "live", width: 320 });
    await expectSelfViewClear(page);

    await page.goto("/dashboard/student");
    await expect
      .poll(
        async () => (await integrityEvents(request, token, sessionId)).filter((e) => e.event_type === "NO_FACE_DETECTED").map((e) => e.duration_ms),
        { timeout: 15_000 }
      )
      .toEqual([expect.any(Number)]);
    const [absence] = (await integrityEvents(request, token, sessionId)).filter((e) => e.event_type === "NO_FACE_DETECTED");
    expect(absence.duration_ms).toBeGreaterThanOrEqual(3000);
    expect(Object.keys(absence.details_json)).toEqual([]);
    expect(await cameraDenied(request, token, sessionId)).toEqual([]);
    expect(badBodies, "only JSON, never images, goes to the API").toEqual([]);
  }));

  for (const width of [1440, 375]) {
    test(`a stopped camera records stopped and can be turned back on at ${width}`, ({ request }) =>
      withFakeCamera(["camera"], async (page) => {
        await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
        // Chromium's fake camera. Count camera requests: "back on" must ask the browser again.
        await page.addInitScript(() => {
          const devices = navigator.mediaDevices;
          const original = devices.getUserMedia.bind(devices);
          (window as Window & { __cameraRequests?: number }).__cameraRequests = 0;
          devices.getUserMedia = (constraints) => {
            (window as Window & { __cameraRequests?: number }).__cameraRequests! += 1;
            return original(constraints);
          };
        });
        const { sessionId, token } = await startInterview(page, request);
        await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
        await expect(selfView(page).getByText(DETECTION_STATUS)).toBeVisible({ timeout: 60_000 });
        expect(await selfViewTrack(page), "the fake camera is streaming").toEqual({ readyState: "live", width: 640 });
        // The device cannot be unplugged here: fire the track's own "ended" event instead.
        await page.evaluate(() => {
          const video = document.querySelector<HTMLVideoElement>('video[aria-label="Camera self-view"]');
          (video?.srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event("ended"));
        });
        await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible();
        await expect(page.getByText("Camera is off. This has been recorded.")).toBeVisible();
        await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["stopped"]);
        expect(await cameraRequests(page)).toBe(1);
        // A real click (no force): nothing may sit on top of the button, at any width.
        await selfView(page).getByRole("button", { name: "Turn camera back on" }).click({ timeout: 10_000 });
        await expect.poll(() => cameraRequests(page)).toBe(2);
        await expect(consentDialog(page)).toHaveCount(0);
        // Back on means a new live picture that detection reads again.
        await expect(selfView(page).getByText(DETECTION_STATUS)).toBeVisible({ timeout: 30_000 });
        expect(await selfViewTrack(page), "the camera streams again").toEqual({ readyState: "live", width: 640 });
        expect(await cameraDenied(request, token, sessionId)).toEqual(["stopped"]);
      }));
  }

  test("detection pauses while the report is graded and resumes if the finish fails", ({ request }) =>
    withFakeCamera(["camera"], async (page) => {
      test.setTimeout(300_000);
      // A live camera that shows no face; track stops prove the camera is released once the finish succeeds.
      await useCanvasCamera(page);
      const faceTypes = ["NO_FACE_DETECTED", "MULTIPLE_FACES_DETECTED", "FACE_AWAY", "CAMERA_DENIED"];
      const { sessionId, token } = await startInterview(page, request, "none");
      await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
      await expect(selfView(page).getByText("No face", { exact: true })).toBeVisible({ timeout: 60_000 });
      const noFaceNotice = page.getByText(FACE_NOTICE);
      await expect(noFaceNotice).toBeVisible({ timeout: 15_000 });
      await expect(noFaceNotice).toHaveCount(0, { timeout: 10_000 });

      // Hold the report request until the test has watched the page for a while, then fail it.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let submitStarted = false;
      const submitRoute = "**/assessment/sessions/*/submit";
      await page.route(submitRoute, async (route) => {
        const req = route.request();
        if (req.method() !== "POST") return route.continue();
        submitStarted = true;
        await held;
        const origin = (await req.allHeaders())["origin"] ?? UI_BASE;
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" },
          body: JSON.stringify({ detail: "held by the test" }),
        });
      });
      // Face events posted once the report request has gone out (the server would refuse them).
      const lateFaceBatches: string[] = [];
      page.on("request", (req) => {
        if (!submitStarted || !req.url().includes("/integrity/events/batch")) return;
        const body = req.postData() ?? "";
        if (faceTypes.some((type) => body.includes(type))) lateFaceBatches.push(body);
      });
      // Every notice text that shows from now on.
      await page.evaluate(() => {
        const state = window as Window & { __notices?: string[] };
        state.__notices = [];
        const seen = () => {
          for (const region of document.querySelectorAll('[role="status"]')) {
            const text = region.textContent ?? "";
            if (text.includes("This has been recorded.")) state.__notices!.push(text);
          }
        };
        new MutationObserver(seen).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      const notices = () => page.evaluate(() => (window as Window & { __notices?: string[] }).__notices ?? []);

      await page.getByRole("button", { name: "Finish Assessment" }).click();
      await expect.poll(() => submitStarted, { timeout: 30_000 }).toBe(true);
      // The fake camera never shows a face: running detection would raise a notice within about 3 s.
      await page.waitForTimeout(9_000);
      expect(await notices(), "no notice while grading").toEqual([]);
      expect(lateFaceBatches, "no face event while grading").toEqual([]);
      const pausedNoFace = (await integrityEvents(request, token, sessionId)).filter((e) => e.event_type === "NO_FACE_DETECTED");
      expect(pausedNoFace, "the open spell was recorded before the report request").toHaveLength(1);

      // The finish fails and the candidate stays: detection starts again.
      release();
      await expect(page.getByText("Check your answer and try again.")).toBeVisible({ timeout: 15_000 });
      await expect(noFaceNotice).toBeVisible({ timeout: 15_000 });
      expect(await trackStops(page)).toBe(0);

      // A finish that succeeds leaves the page and releases the camera.
      await page.unroute(submitRoute);
      await page.getByRole("button", { name: "Finish Assessment" }).click();
      await page.waitForURL(/\/dashboard\/student\/results/, { timeout: 120_000 });
      await expect.poll(() => trackStops(page)).toBeGreaterThan(0);
      const events = await integrityEvents(request, token, sessionId);
      expect(events.filter((e) => e.event_type === "NO_FACE_DETECTED"), "one spell before each finish").toHaveLength(2);
      expect(await cameraDenied(request, token, sessionId)).toEqual([]);
    }));

  test("a camera that stops while the face model loads records stopped", ({ request }) =>
    withFakeCamera(["camera"], async (page) => {
      // A canvas stream whose track the test can end on cue; the hook attaches its "ended"
      // listener only once the model has loaded, and "ended" does not replay.
      await useCanvasCamera(page);
      // Hold the face model until the camera has stopped.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let modelRequested = false;
      await page.route("**/mediapipe/**", async (route) => {
        modelRequested = true;
        await held;
        await route.continue();
      });
      const { sessionId, token } = await startInterview(page, request);
      await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
      await expect.poll(() => modelRequested, { timeout: 30_000 }).toBe(true);
      expect(await cameraRequests(page)).toBe(1);
      // The camera goes away (unplugged, taken by another app) before anything listens:
      // the track ends and its "ended" event reaches no one.
      await page.evaluate(() => {
        const track = (window as Window & { __lastTrack?: MediaStreamTrack }).__lastTrack!;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      });
      release();

      await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Camera is off. This has been recorded.")).toBeVisible();
      await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["stopped"]);

      // The model is loaded now: turning the camera back on starts detection on a live stream.
      await page.unroute("**/mediapipe/**");
      await selfView(page).getByRole("button", { name: "Turn camera back on" }).click({ timeout: 10_000 });
      await expect.poll(() => cameraRequests(page)).toBe(2);
      await expect(selfView(page).getByText("No face", { exact: true })).toBeVisible({ timeout: 30_000 });
      expect(await selfViewTrack(page)).toEqual({ readyState: "live", width: 320 });
      expect(await cameraDenied(request, token, sessionId)).toEqual(["stopped"]);
    }));

  test("model failure records model_failed", ({ request }) => withFakeCamera(["camera"], async (page) => {
    await page.route("**/mediapipe/**", (route) => route.abort());
    const { sessionId, token } = await startInterview(page, request);
    await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
    await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Camera is off. This has been recorded.")).toBeVisible();
    await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["model_failed"]);
    await expectAnswerBoxTypes(page);
  }));
});

test.describe("with a camera the browser refuses", () => {
  test("browser refusal records denied", ({ request }) => withFakeCamera([], async (page) => {
    const { sessionId, token } = await startInterview(page, request);
    await consentDialog(page).getByRole("button", { name: "Turn on camera" }).click();
    await expect(selfView(page).getByText("Camera off", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => cameraDenied(request, token, sessionId), { timeout: 15_000 }).toEqual(["denied"]);
    await expectAnswerBoxTypes(page);
  }));
});

test("other pages load no face model", async ({ page }) => {
  const faceModel = watchFaceModel(page);
  await demoLogin(page, "candidate");
  for (const path of ["/dashboard/student", "/dashboard/student/results"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForLoadState("networkidle");
  }
  expect(faceModel).toEqual([]);
});
