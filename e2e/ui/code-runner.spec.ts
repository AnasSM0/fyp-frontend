import { APIRequestContext, expect, Page, test } from "@playwright/test";
import { backendAvailable, demoLogin, expectRealBackend } from "./helpers";

/**
 * The interview screen against the real code runner. Needs the HirdUp API and
 * Docker with the runner images built (`/health` reports code_runner "ready");
 * skips otherwise. Each test signs up a fresh candidate, starts a session, answers
 * the questions before the runnable coding question over the API, then opens it.
 */

const API_BASE = process.env.E2E_API_URL ?? "http://localhost:8000";

type Example = { name: string };
type Question = {
  id: string;
  question_type: string;
  execution_supported: boolean;
  languages: string[];
  starter_by_language: Record<string, string>;
  examples: Example[];
  objective_options?: Array<{ id: string; text: string }>;
};
type SessionDetail = {
  session: { id: string };
  current_question: Question | null;
  answers: Array<{ assessment_question_id: string; metadata: Record<string, unknown> }>;
};

async function runnerReady(): Promise<boolean> {
  if (!(await backendAvailable())) return false;
  try {
    const response = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(30_000) });
    const body = (await response.json()) as { code_runner?: string };
    return body.code_runner === "ready";
  } catch {
    return false;
  }
}

test.beforeEach(async () => {
  test.skip(!(await runnerReady()), "needs the HirdUp API and a ready Docker code runner");
});

/**
 * Signs up a new candidate with a complete profile and puts its session in the
 * browser. A fresh account each test: the plan never repeats a question for a
 * candidate, so a reused account runs out of runnable coding questions.
 */
async function signInFreshCandidate(page: Page, request: APIRequestContext): Promise<string> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const signup = await request.post(`${API_BASE}/auth/signup`, {
    data: { email: `code-runner-e2e-${id}@example.com`, password: `e2e-${id}-pass`, role: "candidate" },
  });
  expect(signup.ok(), `signup -> ${signup.status()}`).toBeTruthy();
  const { access_token: token, user } = (await signup.json()) as { access_token: string; user: unknown };
  const profile = await request.put(`${API_BASE}/profiles/candidate/me`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      full_name: "Code Runner E2E",
      university: "FAST NUCES",
      degree: "BS Computer Science",
      graduation_year: 2026,
      gpa: 3.5,
      gpa_scale: 4,
      target_role: "Full Stack Developer",
      experience_level: "Student / Early Career",
      tech_stack: ["React", "TypeScript", "FastAPI"],
      skills: ["Python", "TypeScript"],
      profile_complete: true,
    },
  });
  expect(profile.ok(), `profile -> ${profile.status()} ${await profile.text()}`).toBeTruthy();
  await page.evaluate(
    ([t, u]) => {
      window.localStorage.setItem("xlr8_api_token", t);
      window.localStorage.setItem("xlr8_api_user", u);
    },
    [token, JSON.stringify(user)]
  );
  return token;
}

async function api<T>(request: APIRequestContext, token: string, method: "GET" | "POST", path: string, data?: unknown): Promise<T> {
  const response = await request.fetch(`${API_BASE}${path}`, {
    method,
    data,
    headers: { Authorization: `Bearer ${token}` },
    timeout: 90_000,
  });
  expect(response.ok(), `${method} ${path} -> ${response.status()} ${await response.text()}`).toBeTruthy();
  return (await response.json()) as T;
}

/** A new session whose current question is runnable in Python and Java. */
async function openRunnableQuestion(page: Page, request: APIRequestContext): Promise<{ sessionId: string; question: Question; token: string }> {
  await demoLogin(page, "candidate");
  const token = await signInFreshCandidate(page, request);
  for (let attempt = 0; attempt < 5; attempt++) {
    let detail = await api<SessionDetail>(request, token, "POST", "/assessments/sessions", { force_new: true });
    const sessionId = detail.session.id;
    for (let step = 0; step < 15 && detail.current_question && !detail.current_question.execution_supported; step++) {
      const question = detail.current_question;
      const option = question.objective_options?.[0];
      await api(request, token, "POST", `/assessments/sessions/${sessionId}/answers`, {
        assessment_question_id: question.id,
        answer_text: option ? null : "I would state my assumptions, walk through the approach and its tradeoffs, and check edge cases.",
        selected_option_id: option?.id ?? null,
        duration_seconds: 30,
        metadata: { source: "e2e" },
      });
      detail = await api<SessionDetail>(request, token, "GET", `/assessments/sessions/${sessionId}`);
    }
    const question = detail.current_question;
    if (question?.execution_supported && question.languages.includes("python") && question.languages.includes("java")) {
      await page.goto(`/dashboard/student/interview?sessionId=${encodeURIComponent(sessionId)}`);
      await expectRealBackend(page);
      await expect(editor(page)).toBeVisible({ timeout: 60_000 });
      return { sessionId, question, token };
    }
  }
  throw new Error("no session reached a coding question runnable in Python and Java");
}

const editor = (page: Page) => page.getByRole("textbox", { name: "Code answer editor" });
const picker = (page: Page) => page.getByRole("group", { name: "Language" });

test("language picker lists languages", async ({ page, request }) => {
  const { question } = await openRunnableQuestion(page, request);
  const labels: Record<string, string> = {
    python: "Python", javascript: "JavaScript", typescript: "TypeScript", java: "Java", cpp: "C++", sql: "SQL",
  };
  const group = picker(page);
  await expect(group).toBeVisible();
  await expect(group.getByRole("button")).toHaveCount(question.languages.length);
  for (const language of question.languages) {
    await expect(group.getByRole("button", { name: labels[language], exact: true })).toBeVisible();
  }
  // First language selected, its starter loaded and its tab name shown.
  await expect(group.getByRole("button", { name: "Python", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("solution.py", { exact: true })).toBeVisible();
  await expect(editor(page)).toHaveValue(question.starter_by_language.python);

  await group.getByRole("button", { name: "Java", exact: true }).click();
  await expect(page.getByText("Solution.java", { exact: true })).toBeVisible();
  await expect(editor(page)).toHaveValue(question.starter_by_language.java);
});

test("switching language keeps each draft", async ({ page, request }) => {
  const { sessionId, question } = await openRunnableQuestion(page, request);
  const group = picker(page);
  const pythonDraft = `${question.starter_by_language.python}\n# python draft kept\n`;
  await editor(page).fill(pythonDraft);

  await group.getByRole("button", { name: "Java", exact: true }).click();
  await expect(editor(page)).toHaveValue(question.starter_by_language.java);
  const javaDraft = `${question.starter_by_language.java}\n// java draft kept\n`;
  await editor(page).fill(javaDraft);

  await group.getByRole("button", { name: "Python", exact: true }).click();
  await expect(editor(page)).toHaveValue(pythonDraft);
  await group.getByRole("button", { name: "Java", exact: true }).click();
  await expect(editor(page)).toHaveValue(javaDraft);

  // Drafts survive a reload: they live in localStorage under the per-language key.
  const stored = await page.evaluate(
    ([sid, qid]) => window.localStorage.getItem(`hirdup:draft:${sid}:${qid}:python`),
    [sessionId, question.id]
  );
  expect(stored).toBe(pythonDraft);
  await page.reload();
  await expect(editor(page)).toBeVisible({ timeout: 60_000 });
  await picker(page).getByRole("button", { name: "Python", exact: true }).click();
  await expect(editor(page)).toHaveValue(pythonDraft);
});

test("run shows example results", async ({ page, request }) => {
  const { question } = await openRunnableQuestion(page, request);
  // The starter code is not a solution: every example runs and fails.
  await page.getByRole("button", { name: "Run Code" }).click();
  await expect(page.getByRole("button", { name: /Running tests/ })).toBeVisible();
  const consolePanel = page.getByRole("log", { name: "Console output" });
  await expect(consolePanel.getByText(/\d+ of \d+ tests passed|All \d+ tests passed/)).toBeVisible({ timeout: 60_000 });
  for (const example of question.examples) {
    await expect(consolePanel.getByText(new RegExp(`^(PASS|FAIL) ${escapeRegExp(example.name)}$`))).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Run Code" })).toBeEnabled();
});

test("compile error shows the compiler message", async ({ page, request }) => {
  await openRunnableQuestion(page, request);
  await picker(page).getByRole("button", { name: "Java", exact: true }).click();
  await editor(page).fill("class Solution {\n  int broken = ;\n}\n");
  await page.getByRole("button", { name: "Run Code" }).click();
  const consolePanel = page.getByRole("log", { name: "Console output" });
  await expect(consolePanel.getByText(/Your code could not be loaded/)).toBeVisible({ timeout: 90_000 });
  // javac's own diagnostic, not a generic failure line.
  await expect(consolePanel.getByText(/illegal start of expression/).first()).toBeVisible();
  await expect(consolePanel.getByText(/^(PASS|FAIL) /)).toHaveCount(0);
});

test("submit stores hidden summary", async ({ page, request }) => {
  const { sessionId, question, token } = await openRunnableQuestion(page, request);
  // An unchanged starter is scored as no code without running: edit it so the hidden tests really run.
  await editor(page).fill(`${await editor(page).inputValue()}\n# edited\n`);
  await page.getByRole("button", { name: "Submit Answer" }).click();
  await expect(page.getByRole("status").getByText(/Hidden tests: \d+ of \d+ passed/)).toBeVisible({ timeout: 60_000 });

  const detail = await api<SessionDetail>(request, token, "GET", `/assessments/sessions/${sessionId}`);
  const answer = detail.answers.find((item) => item.assessment_question_id === question.id);
  const hidden = answer?.metadata.hidden_tests as { status: string; total: number; language: string } | undefined;
  expect(hidden?.status).not.toBe("not_run");
  expect(hidden?.language).toBe("python");
  expect(hidden?.total ?? 0).toBeGreaterThan(question.examples.length);
});

test("ai graded question shows no run button", async ({ page, request }) => {
  const { sessionId } = await openRunnableQuestion(page, request);
  // The plan only puts runnable questions in the coding slot, so turn this one into
  // an AI-graded one (the shape the API sends for React and pseudocode questions).
  await page.route(`**/assessments/sessions/${sessionId}`, async (route) => {
    const response = await route.fetch();
    const detail = (await response.json()) as SessionDetail & { current_question: Record<string, unknown> };
    detail.current_question = {
      ...detail.current_question,
      execution_supported: false,
      execution_reason: "Graded by the AI against the rubric",
      execution_kind: null,
      languages: [],
      starter_by_language: {},
      examples: [],
      language: null,
      starter_code: null,
    };
    await route.fulfill({ response, json: detail });
  });
  await page.reload();
  await expect(editor(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Graded by the AI against the rubric").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Run Code" })).toHaveCount(0);
  await expect(picker(page)).toHaveCount(0);
  await expect(page.getByText("solution.py", { exact: true })).toHaveCount(0);
});

test("tab key indents inside editor", async ({ page, request }) => {
  await openRunnableQuestion(page, request);
  const box = editor(page);
  await box.fill("x = 1");
  await box.press("Home");
  await box.press("Tab");
  await expect(box).toHaveValue("  x = 1");
  await expect(box).toBeFocused();
  await box.press("Shift+Tab");
  await expect(box).toHaveValue("x = 1");
  await expect(box).toBeFocused();
  // The gutter is decoration only.
  await expect(page.getByTestId("editor-gutter")).toHaveAttribute("aria-hidden", "true");
});

test("runner offline disables run", async ({ page, request }) => {
  const { sessionId, question } = await openRunnableQuestion(page, request);
  await page.route("**/health", (route) =>
    route.fulfill({ json: { status: "ok", database: "ok", code_runner: "offline" } })
  );
  await page.route(`**/assessments/sessions/${sessionId}/questions/${question.id}/run-code`, (route) =>
    route.fulfill({
      json: {
        status: "offline", passed_count: 0, failed_count: 3, total_count: 3, runtime_ms: 0, test_results: [],
        stdout: "", stderr: "", message: "Code runner offline: code is not run on this server.",
      },
    })
  );
  await page.reload();
  await expect(editor(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Run Code" })).toBeDisabled();
  await expect(page.getByText("Code runner offline", { exact: true })).toBeVisible();
  // Submit still works: the answer is kept and the tests are retried for the report.
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeEnabled();
});

test("offline run disables run until the runner is back", async ({ page, request }) => {
  // Recheck /health every second instead of every 30 s (test hook; the app default is unchanged).
  await page.addInitScript(() => {
    (window as Window & { __hirdupRunnerRecheckMs?: number }).__hirdupRunnerRecheckMs = 1000;
  });
  let health = "ready";
  await page.route("**/health", (route) =>
    route.fulfill({ json: { status: "ok", database: "ok", code_runner: health } })
  );
  const { sessionId, question } = await openRunnableQuestion(page, request);
  const runButton = page.getByRole("button", { name: "Run Code" });
  await expect(runButton).toBeEnabled();

  // /health said ready, but the run finds Docker gone (the executor's RunnerOffline).
  health = "offline";
  const runCode = `**/assessments/sessions/${sessionId}/questions/${question.id}/run-code`;
  await page.route(runCode, (route) =>
    route.fulfill({
      json: {
        status: "offline", passed_count: 0, failed_count: 3, total_count: 3, runtime_ms: 0, test_results: [],
        stdout: "", stderr: "", message: "Code runner offline: docker is not answering",
      },
    })
  );
  await runButton.click();
  await expect(runButton).toBeDisabled();
  await expect(page.getByText("Code runner offline", { exact: true })).toBeVisible();
  // Rechecks that still say offline keep it off.
  await page.waitForTimeout(2500);
  await expect(runButton).toBeDisabled();

  // Docker is back: the next recheck brings Run Code back without a reload, and runs work.
  health = "ready";
  await page.unroute(runCode);
  await expect(runButton).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByText("Code runner offline", { exact: true })).toHaveCount(0);
  await runButton.click();
  await expect(
    page.getByRole("log", { name: "Console output" }).getByText(/\d+ of \d+ tests passed|All \d+ tests passed/)
  ).toBeVisible({ timeout: 60_000 });
});

test("submit waits for a run in flight", async ({ page, request }) => {
  const { sessionId, question } = await openRunnableQuestion(page, request);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/assessments/sessions/${sessionId}/questions/${question.id}/run-code`, async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Run Code" }).click();
  await expect(page.getByRole("button", { name: /Running tests/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeDisabled();
  release();
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeEnabled({ timeout: 60_000 });
});

test("empty code is not sent to the runner", async ({ page, request }) => {
  await openRunnableQuestion(page, request);
  let runCalls = 0;
  await page.route("**/run-code", (route) => {
    runCalls += 1;
    return route.continue();
  });
  await editor(page).fill("   \n");
  await page.getByRole("button", { name: "Run Code" }).click();
  await expect(page.getByRole("log", { name: "Console output" }).getByText("Write some code before running it.")).toBeVisible();
  expect(runCalls).toBe(0);
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
