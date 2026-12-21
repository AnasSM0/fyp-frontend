import { expect, Page, test } from "@playwright/test";
import { demoLogin, passCameraConsent } from "./helpers";

/**
 * Booth mode start screen and the full client reset. Backend calls are mocked, so this
 * needs only the frontend. Start it with NEXT_PUBLIC_BOOTH_MODE=true (the
 * "hirdup-frontend-booth-dev" launch config); the Sign Out case also works without it.
 */

const GUEST_USER = { id: "guest-1", email: "guest-1@booth.local", role: "candidate", is_active: true };

async function mockGuest(page: Page, bodies: Array<Record<string, unknown>> = []) {
  await page.route("**/booth/guest", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: "booth-token",
        token_type: "bearer",
        user: { ...GUEST_USER, role: bodies[bodies.length - 1].role ?? "candidate" },
      }),
    });
  });
  await page.route("**/assessments/sessions/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "null" })
  );
}

async function keysMatching(page: Page, pattern: RegExp): Promise<string[]> {
  return page.evaluate(
    (source) => Object.keys(window.localStorage).filter((key) => new RegExp(source).test(key)),
    pattern.source
  );
}

test("start screen shows both paths", async ({ page }) => {
  await page.goto("/booth");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Get interviewed by AI. Then hire yourself.");
  await expect(page.getByRole("button", { name: /Quick tour, about 7 min/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Full experience, 25 to 35 min/ })).toBeVisible();
  for (const role of ["Frontend", "Backend", "Full Stack", "AI/ML", "Database"]) {
    await expect(page.getByRole("button", { name: role, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel("GPA", { exact: true })).toBeVisible();
  for (const scale of ["4", "5", "10"]) {
    await expect(page.getByRole("button", { name: scale, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel(/First name/)).toBeVisible();
  await expect(page.getByText(/camera/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /what we store/i })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("link", { name: "See the normal signup page" })).toHaveAttribute("href", "/signup");
  // Quick tour needs a role and a GPA first.
  await expect(page.getByRole("button", { name: /Quick tour/ })).toBeDisabled();
});

test("quick tour creates a guest and opens prep", async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, bodies);
  await page.goto("/booth");
  await page.getByRole("button", { name: "Frontend", exact: true }).click();
  await page.getByLabel("GPA", { exact: true }).fill("3.2");
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByRole("button", { name: /Quick tour/ }).click();
  await page.waitForURL(/\/dashboard\/student\/interview\/prep$/, { timeout: 60_000 });
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ role: "candidate", path: "quick", target_role: "frontend", gpa: 3.2, gpa_scale: 4 });
  expect(String(bodies[0].visit_id)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  const visit = await page.evaluate(() => JSON.parse(window.localStorage.getItem("hirdup_booth_visit") ?? "null"));
  expect(visit.path).toBe("quick");
  expect(visit.candidate.token).toBe("booth-token");
  expect(await page.evaluate(() => window.localStorage.getItem("xlr8_api_token"))).toBe("booth-token");
});

test("full experience opens onboarding", async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, bodies);
  await page.goto("/booth");
  await page.getByLabel(/First name/).fill("Sara");
  await page.getByRole("button", { name: /Full experience/ }).click();
  await page.waitForURL(/\/onboarding$/, { timeout: 60_000 });
  expect(bodies[0]).toMatchObject({ role: "candidate", path: "full", first_name: "Sara" });
});

test("opening /booth clears a previous visitor", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => {
    window.localStorage.setItem("xlr8_api_token", "old-token");
    window.localStorage.setItem("hirdup_booth_visit", JSON.stringify({ visit_id: "old-visit-1", path: "quick" }));
    window.localStorage.setItem("hirdup:draft:s1:q1:python", "print('old')");
    window.sessionStorage.setItem("anything", "old");
  });
  await page.goto("/booth");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup)/)).toEqual([]);
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
});

test("sign out clears all client state", async ({ page }) => {
  await demoLogin(page, "candidate");
  await page.evaluate(() => {
    window.localStorage.setItem("xlr8_active_assessment_session_id", "s1");
    window.localStorage.setItem("xlr8_finished_assessment_session_id", "s0");
    window.localStorage.setItem("hirdup:draft:s1:q1:python", "print('draft')");
    window.localStorage.setItem("hirdup:draft-language:s1:q1", "python");
    window.localStorage.setItem("hirdup_booth_visit", JSON.stringify({ visit_id: "v-12345678", path: "quick" }));
    window.localStorage.setItem("dev_ai_provider", "stub");
  });
  await page.getByRole("button", { name: "Sign Out" }).first().click();
  await page.waitForURL(/\/booth$/, { timeout: 30_000 });
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup|dev_ai_provider)/)).toEqual([]);
});

// ---------------------------------------------------------------------------------------
// Booth flow screens: short prep, recruiter switch, next visitor and the idle reset.
// ---------------------------------------------------------------------------------------

const VISIT_ID = "visit-abc12345";
const CAND = { token: "cand-token", user: { id: "c-1", email: "c-1@booth.local", role: "candidate", is_active: true } };
const RECR = { token: "recr-token", user: { id: "r-1", email: "r-1@booth.local", role: "recruiter", is_active: true } };

type SeedVisit = { path: "quick" | "full"; target_role?: string; recruiter?: boolean; active?: "candidate" | "recruiter" };

/** Puts a booth visit and its active session in the browser, like the start screen would. */
async function seedVisit(page: Page, options: SeedVisit) {
  await page.goto("/login");
  await page.evaluate(
    ({ options: o, visitId, cand, recr }) => {
      const visit: Record<string, unknown> = { visit_id: visitId, path: o.path, candidate: cand };
      if (o.target_role) visit.target_role = o.target_role;
      if (o.recruiter) visit.recruiter = recr;
      window.localStorage.setItem("hirdup_booth_visit", JSON.stringify(visit));
      const active = o.active === "recruiter" ? recr : cand;
      window.localStorage.setItem("xlr8_api_token", active.token);
      window.localStorage.setItem("xlr8_api_user", JSON.stringify(active.user));
    },
    { options, visitId: VISIT_ID, cand: CAND, recr: RECR }
  );
}

function report(published: boolean, overrides: Record<string, unknown> = {}) {
  return {
    id: "report-booth",
    session_id: "session-booth",
    candidate_id: "candidate-booth",
    ai_test_score: 73,
    technical_score: 70,
    communication_score: 70,
    problem_solving_score: 70,
    system_design_score: 70,
    code_quality_score: 70,
    project_quality_score: 70,
    academic_score: 92,
    integrity_score: 100,
    verified_score: 71,
    recruiter_summary: "Solid junior signals.",
    published,
    ...overrides,
    report_json: {
      summary: "Solid junior signals.",
      strengths: ["Clear API reasoning."],
      weaknesses: ["Edge cases."],
      question_wise_scores: [],
      integrity_penalty: 0,
      integrity_summary: { risk_level: "clean", events_by_type: {} },
    },
  };
}

async function mockReport(page: Page, published: boolean) {
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(report(published)) })
  );
}

function searchItem(overrides: Record<string, unknown>) {
  return {
    candidate_id: "cand-x",
    profile_id: "profile-x",
    full_name: "Candidate #AB12CD",
    target_role: "Frontend Developer",
    university: "Booth visitor",
    degree: null,
    location: null,
    skills: ["React"],
    tech_stack: ["React"],
    verified_score: 71,
    semantic_match_percent: 80,
    match_explanation: "Matches the accessible UI query.",
    assessment_status: "completed",
    profile_status: "published",
    is_shortlisted: false,
    has_active_invite: false,
    invite_status: null,
    latest_report_id: "report-x",
    booth_note: null,
    is_you: false,
    ...overrides,
  };
}

async function mockSearch(page: Page, items: unknown[]) {
  await page.route("**/api/v1/recruiter/candidates/search*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, total: items.length, page: 1, page_size: 10, matching_mode: "vector" }),
    })
  );
}

test("quick visit starts a short session", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.route("**/profiles/candidate/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "p-1", user_id: "c-1", full_name: "Booth Visitor", university: "Booth visitor", degree: null,
        graduation_year: null, gpa: 3.2, gpa_scale: 4, target_role: "Frontend Developer",
        experience_level: "Student", tech_stack: ["React"], skills: ["JavaScript"], portfolio_url: null,
        linkedin_url: null, resume_url: null, profile_visibility: true, availability_status: "open",
        profile_complete: true,
      }),
    })
  );
  await page.route("**/assessments/sessions/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "null" })
  );
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/assessments/sessions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "stop here" }) });
  });
  await page.goto("/dashboard/student/interview/prep");
  await expect(page.getByText("Short assessment: 3 questions")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Start Assessment" }).click();
  await expect.poll(() => bodies.length, { timeout: 30_000 }).toBeGreaterThan(0);
  expect(bodies[0]).toMatchObject({ length: "short" });
});

test("recruiter switch waits for publish", async ({ page }) => {
  const guestBodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, guestBodies);
  await mockSearch(page, []);
  await seedVisit(page, { path: "quick", target_role: "frontend" });

  await mockReport(page, false);
  await page.goto("/dashboard/student/results");
  const preparing = page.getByRole("button", { name: "Preparing your profile…" });
  await expect(preparing).toBeVisible({ timeout: 60_000 });
  await expect(preparing).toBeDisabled();
  expect(guestBodies).toHaveLength(0);

  await mockReport(page, true);
  await page.reload();
  const switchButton = page.getByRole("button", { name: "Now see it as a recruiter" });
  await expect(switchButton).toBeEnabled({ timeout: 60_000 });
  await switchButton.dblclick();
  await page.waitForURL(/\/dashboard\/company\/search\?q=/, { timeout: 60_000 });
  expect(decodeURIComponent(page.url())).toContain("someone who builds accessible user interfaces");
  expect(guestBodies).toHaveLength(1);
  expect(guestBodies[0]).toMatchObject({ role: "recruiter", visit_id: VISIT_ID, path: "quick" });
  const visit = await page.evaluate(() => JSON.parse(window.localStorage.getItem("hirdup_booth_visit") ?? "null"));
  expect(visit.recruiter.token).toBe("booth-token");
});

test("quick visit switch enables in place once the report is published", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  let reads = 0;
  await page.route("**/evaluations/reports/me/latest", (route) => {
    reads += 1;
    // The first read finds the report ready but not yet published; later reads find it published.
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(report(reads >= 2)) });
  });
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("button", { name: "Now see it as a recruiter" })).toBeEnabled({ timeout: 60_000 });
  expect(reads).toBeGreaterThanOrEqual(2);
});

test("quick visit offers a manual publish when auto-publish never shows", async ({ page }) => {
  await page.clock.install();
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await mockReport(page, false);
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("button", { name: "Preparing your profile…" })).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(65 * 1000);
  await expect(page.getByRole("button", { name: "Publish anonymously and see it as a recruiter" })).toBeEnabled();
});

test("visibility page: quick visit offers a manual publish when auto-publish never shows", async ({ page }) => {
  await page.clock.install();
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await mockReport(page, false);
  await page.route("**/embeddings/candidates/me/status", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ profile_exists: true, profile_visible: false, latest_published_report_id: null, has_embedding: false, embedding: null }),
    })
  );
  await page.goto("/dashboard/student/visibility");
  await expect(page.getByRole("button", { name: "Preparing your profile…" })).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(65 * 1000);
  await expect(page.getByRole("button", { name: "Publish anonymously and see it as a recruiter" })).toBeEnabled();
});

test("full path shows no guided button while the report is still analyzing", async ({ page }) => {
  await seedVisit(page, { path: "full" });
  await page.route("**/evaluations/reports/session/s-1", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Report not found" }) })
  );
  await page.route("**/api/v1/assessment/sessions/s-1/report/status", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "report_generating", report_id: null, retryable: false, error: null, progress_message: "Working" }),
    })
  );
  await page.goto("/dashboard/student/results?sessionId=s-1");
  await expect(page.getByRole("heading", { name: "Generating Your Assessment Report" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Publish anonymously and see it as a recruiter" })).toHaveCount(0);
});

test("recruiter switch reuses an existing recruiter session", async ({ page }) => {
  const guestBodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, guestBodies);
  await mockSearch(page, []);
  await seedVisit(page, { path: "quick", target_role: "backend", recruiter: true });
  await mockReport(page, true);
  await page.goto("/dashboard/student/results");
  await page.getByRole("button", { name: "Now see it as a recruiter" }).click();
  await page.waitForURL(/\/dashboard\/company\/search\?q=/, { timeout: 60_000 });
  expect(guestBodies).toHaveLength(0);
  expect(await page.evaluate(() => window.localStorage.getItem("xlr8_api_token"))).toBe("recr-token");
});

test("own card shows This is you", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await mockSearch(page, [
    searchItem({ candidate_id: "cand-me", is_you: true, verified_score: 54, booth_note: "Below 60: shown for the booth tour" }),
    searchItem({ candidate_id: "cand-other", full_name: "Amina Raza" }),
  ]);
  await page.goto("/dashboard/company/search?q=someone%20who%20builds%20accessible%20user%20interfaces");
  const cards = page.locator("article");
  await expect(cards).toHaveCount(2, { timeout: 60_000 });
  await expect(cards.first().getByText("This is you")).toBeVisible();
  await expect(cards.first().getByText("Below 60: shown for the booth tour")).toBeVisible();
  await expect(cards.nth(1).getByText("This is you")).toHaveCount(0);
  await expect(cards.nth(1).getByText("Below 60: shown for the booth tour")).toHaveCount(0);
});

test("back to my candidate view", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await page.goto("/dashboard/company");
  await page.getByRole("button", { name: "Back to my candidate view" }).click();
  await page.waitForURL(/\/dashboard\/student\/requests$/, { timeout: 60_000 });
  expect(await page.evaluate(() => window.localStorage.getItem("xlr8_api_token"))).toBe("cand-token");
});

test("full path shows guided publish", async ({ page }) => {
  const calls: string[] = [];
  await mockGuest(page, []);
  await page.route("**/booth/guest", async (route) => {
    calls.push("guest");
    await route.fallback();
  });
  await mockSearch(page, []);
  await seedVisit(page, { path: "full" });
  await mockReport(page, false);
  await page.route("**/evaluations/reports/report-booth/publish", async (route) => {
    calls.push("publish");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ report: report(true), embedding: null }),
    });
  });
  await page.goto("/dashboard/student/results");
  const guided = page.getByRole("button", { name: "Publish anonymously and see it as a recruiter" });
  await expect(guided).toBeVisible({ timeout: 60_000 });
  await guided.click();
  await page.waitForURL(/\/dashboard\/company\/search\?q=/, { timeout: 60_000 });
  expect(calls).toEqual(["publish", "guest"]);
});

test("visibility page offers the recruiter switch", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await mockReport(page, true);
  await page.route("**/embeddings/candidates/me/status", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ profile_exists: true, profile_visible: true, latest_published_report_id: "report-booth", has_embedding: true, embedding: null }),
    })
  );
  await page.goto("/dashboard/student/visibility");
  await expect(page.getByRole("button", { name: "Now see it as a recruiter" })).toBeEnabled({ timeout: 60_000 });
});

test("onboarding says profile stays anonymous", async ({ page }) => {
  const line = "Your profile stays anonymous until a recruiter sends you a bid.";
  await seedVisit(page, { path: "full" });
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Build your verified talent profile" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(line)).toBeVisible();

  await page.evaluate(() => window.localStorage.removeItem("hirdup_booth_visit"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Build your verified talent profile" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(line)).toHaveCount(0);
});

test("next visitor wipes and returns to start", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.evaluate(() => {
    window.localStorage.setItem("xlr8_active_assessment_session_id", "s1");
    window.localStorage.setItem("hirdup:draft:s1:q1:python", "print('draft')");
    window.sessionStorage.setItem("anything", "old");
  });
  await page.goto("/dashboard/student");
  await page.getByRole("button", { name: "Next visitor" }).first().click();
  await page.waitForURL(/\/booth$/, { timeout: 60_000 });
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup)/)).toEqual([]);
});

test("idle guard resets", async ({ page }) => {
  await page.clock.install();
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.goto("/dashboard/student");
  await expect(page.getByRole("button", { name: "Next visitor" }).first()).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(5 * 60 * 1000 + 500);
  await expect(page.getByText("Still there?")).toBeVisible();
  await page.clock.runFor(30 * 1000 + 500);
  await page.waitForURL(/\/booth$/, { timeout: 60_000 });
});

test("onboarding has Next visitor and an idle reset", async ({ page }) => {
  await page.clock.install();
  await seedVisit(page, { path: "full" });
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Build your verified talent profile" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Next visitor" })).toBeVisible();
  await page.clock.runFor(5 * 60 * 1000 + 500);
  await expect(page.getByText("Still there?")).toBeVisible();
  await page.clock.runFor(30 * 1000 + 500);
  await page.waitForURL(/\/booth$/, { timeout: 60_000 });
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup)/)).toEqual([]);
});

test("onboarding Next visitor wipes and returns to start", async ({ page }) => {
  await seedVisit(page, { path: "full" });
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Next visitor" }).click();
  await page.waitForURL(/\/booth$/, { timeout: 60_000 });
});

test("interview focus layout has Next visitor", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.goto("/dashboard/student/interview");
  await expect(page.getByRole("button", { name: "Next visitor" })).toBeVisible({ timeout: 60_000 });
});

test("sign out in booth mode returns to the booth start screen", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.goto("/dashboard/student");
  await page.getByRole("button", { name: "Sign Out" }).first().click();
  await page.waitForURL(/\/booth$/, { timeout: 60_000 });
});

test("input cancels the idle guard", async ({ page }) => {
  await page.clock.install();
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.goto("/dashboard/student");
  await expect(page.getByRole("button", { name: "Next visitor" }).first()).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(5 * 60 * 1000 + 500);
  await expect(page.getByText("Still there?")).toBeVisible();
  await page.keyboard.press("Shift");
  await expect(page.getByText("Still there?")).toHaveCount(0);
  await page.clock.runFor(60 * 1000);
  await expect(page).toHaveURL(/\/dashboard\/student/);
});

test("no booth controls without a visit", async ({ page }) => {
  await demoLogin(page, "candidate");
  await expect(page.getByRole("button", { name: "Next visitor" })).toHaveCount(0);
  await mockReport(page, true);
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("heading", { name: "What your score means" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /Now see it as a recruiter|Preparing your profile/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next visitor" })).toHaveCount(0);
});


// ---------------------------------------------------------------------------------------
// Honest provider labels and the offline marker (Task 9).
// ---------------------------------------------------------------------------------------

function reportWithProvider(metadata: Record<string, unknown> | null) {
  const base = report(true);
  if (metadata) base.report_json = { ...base.report_json, provider_metadata: metadata } as typeof base.report_json;
  return base;
}

async function openResultsWith(page: Page, metadata: Record<string, unknown> | null) {
  await seedVisit(page, { path: "quick", target_role: "frontend" });
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(reportWithProvider(metadata)) })
  );
  await mockSearch(page, []);
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("heading", { name: "What your score means" })).toBeVisible({ timeout: 60_000 });
}

test("results show provider line", async ({ page }) => {
  await openResultsWith(page, { actual_provider: "deepseek", requested_provider: "deepseek", fallback_used: false, warnings: [] });
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by DeepSeek");
});

test("results show budget reached stub line", async ({ page }) => {
  await openResultsWith(page, {
    actual_provider: "stub",
    requested_provider: "deepseek",
    fallback_used: true,
    warnings: ["AI budget for today reached; graded by the offline stub."],
  });
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by the offline stub: AI budget reached");
});

test("results show no connection stub line", async ({ page }) => {
  await openResultsWith(page, {
    actual_provider: "stub",
    requested_provider: "deepseek",
    fallback_used: true,
    warnings: ["DEEPSEEK provider failed: timeout", "Deterministic stub fallback used after real AI provider failure."],
  });
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by the offline stub: no connection");
});

test("results show plain stub line when the stub was asked for", async ({ page }) => {
  await openResultsWith(page, {
    actual_provider: "stub",
    requested_provider: "stub",
    fallback_used: false,
    warnings: ["Stub provider explicitly requested."],
  });
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by the offline stub");
});

test("results show no provider line for old reports", async ({ page }) => {
  await openResultsWith(page, null);
  await expect(page.getByTestId("provider-line")).toHaveCount(0);
  await expect(page.getByText(/Graded by/)).toHaveCount(0);
});

test("offline marker on cards", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await mockSearch(page, [
    searchItem({ candidate_id: "cand-off", full_name: "Offline One", graded_offline: true }),
    searchItem({ candidate_id: "cand-on", full_name: "Online Two", graded_offline: false }),
  ]);
  await page.goto("/dashboard/company/search?q=someone%20who%20builds%20accessible%20user%20interfaces");
  const cards = page.locator("article");
  await expect(cards).toHaveCount(2, { timeout: 60_000 });
  await expect(cards.first().getByText("offline grading")).toBeVisible();
  await expect(cards.nth(1).getByText("offline grading")).toHaveCount(0);
});

test("offline marker on leaderboard", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  const entry = (rank: number, id: string, offline: boolean) => ({
    rank, candidate_id: id, full_name: `Entry ${rank}`, target_role: "Frontend Developer", domain: "frontend",
    domain_label: "Frontend", verified_score: 80 - rank, ai_test_score: 70, integrity_score: 100,
    top_skills: ["React"], summary: null, is_shortlisted: false, invite_status: null, graded_offline: offline,
  });
  await page.route("**/api/v1/recruiter/leaderboard*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        domain: "global", domain_label: "All roles", domains: { global: "All roles" }, total: 4, page: 1, page_size: 20,
        items: [entry(1, "l-1", false), entry(2, "l-2", false), entry(3, "l-3", false), entry(4, "l-4", true)],
      }),
    })
  );
  await page.goto("/dashboard/company/leaderboard");
  await expect(page.getByText("Entry 4")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("offline grading")).toHaveCount(1);
});

test("recruiter report shows the provider line", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await page.route("**/recruiter/candidates/cand-r/transcript", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidate_id: "cand-r", display_name: "Sam", report_id: "r-1", verified_score: 74,
        communication_summary: { ai_communication_score: 70, confidence_score: 60, confidence_label: "steady", clarity_score: 65, structure_score: 65, answers_analysed: 3, method: "test" },
        items: [],
      }),
    })
  );
  await page.route("**/recruiter/candidates/cand-r", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidate_id: "cand-r", profile_id: "p-r", full_name: "Sam", target_role: "Backend Engineer", university: "Uni",
        degree: "BSc", location: null, skills: [], tech_stack: [], projects: [], work_experience: [], verified_score: 74,
        profile_evidence_score: 70, academic_score: 80, consistency_score: 70, integrity_penalty: 0, is_shortlisted: false,
        has_active_invite: false, invite_status: null, graded_offline: true,
        latest_report: {
          report_id: "r-1", assessment_session_id: "s-1", overall_score: 74, role_fit: null, summary: "Solid.",
          strengths: [], growth_areas: [], question_feedback_preview: [], verified_skills: [],
          provider_metadata: { actual_provider: "stub", fallback_used: true, offline_reason: "budget" },
        },
      }),
    })
  );
  await page.goto("/dashboard/company/candidate/report?candidateId=cand-r");
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by the offline stub: AI budget reached", { timeout: 60_000 });
});

async function openInterviewNote(page: Page) {
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/interview");
  await passCameraConsent(page);
  await expect(page.locator("header .font-mono").first()).toHaveText(/\d{2}:\d{2}/, { timeout: 60_000 });
}

const USAGE = { date: "2026-12-08", calls: 5, failed_calls: 0, prompt_tokens: 1, completion_tokens: 1, estimated_cost_usd: 0.1, cap: 5, cap_reached: true };

test("interview note says the budget is reached", async ({ page }) => {
  let usageCalls = 0;
  await page.route("**/booth/usage", (route) => {
    usageCalls += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(USAGE) });
  });
  await openInterviewNote(page);
  await expect.poll(() => usageCalls).toBeGreaterThan(0);
  await expect(page.getByText("Graded by the offline stub today: AI budget reached").first()).toBeVisible({ timeout: 30_000 });
});

test("interview note keeps the default when usage is under the cap or fails", async ({ page }) => {
  let usageCalls = 0;
  await page.route("**/booth/usage", (route) => {
    usageCalls += 1;
    return usageCalls === 1
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...USAGE, calls: 1, cap_reached: false }) })
      : route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not found" }) });
  });
  await openInterviewNote(page);
  await expect.poll(() => usageCalls).toBeGreaterThan(0);
  await expect(page.getByText("Graded by the offline stub today: AI budget reached")).toHaveCount(0);
  await expect(page.getByText("Graded by the AI against the rubric").first()).toBeVisible();
});


// ---------------------------------------------------------------------------------------
// Sample candidates are labelled everywhere a recruiter sees them (Task 11).
// ---------------------------------------------------------------------------------------

test("sample badge", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await mockSearch(page, [
    searchItem({ candidate_id: "cand-s", full_name: "Zainab Farooq", is_sample: true }),
    searchItem({ candidate_id: "cand-v", full_name: "Real Visitor", is_sample: false }),
  ]);
  await page.goto("/dashboard/company/search?q=someone%20who%20builds%20accessible%20user%20interfaces");
  const cards = page.locator("article");
  await expect(cards).toHaveCount(2, { timeout: 60_000 });
  await expect(cards.first().getByText("Sample", { exact: true })).toBeVisible();
  await expect(cards.nth(1).getByText("Sample", { exact: true })).toHaveCount(0);
});

test("sample badge on leaderboard", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  const entry = (rank: number, id: string, sample: boolean) => ({
    rank, candidate_id: id, full_name: `Entry ${rank}`, target_role: "Frontend Developer", domain: "frontend",
    domain_label: "Frontend", verified_score: 80 - rank, ai_test_score: 70, integrity_score: 100,
    top_skills: ["React"], summary: null, is_shortlisted: false, invite_status: null, is_sample: sample,
  });
  await page.route("**/api/v1/recruiter/leaderboard*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        domain: "global", domain_label: "All roles", domains: { global: "All roles" }, total: 5, page: 1, page_size: 20,
        items: [entry(1, "l-1", true), entry(2, "l-2", false), entry(3, "l-3", true), entry(4, "l-4", true), entry(5, "l-5", false)],
      }),
    })
  );
  await page.goto("/dashboard/company/leaderboard");
  await expect(page.getByText("Entry 5")).toBeVisible({ timeout: 60_000 });
  // Two podium cards and one list row carry the badge; the other two do not.
  await expect(page.getByTestId("sample-badge")).toHaveCount(3);
});

test("sample badge on the candidate profile", async ({ page }) => {
  await seedVisit(page, { path: "quick", target_role: "frontend", recruiter: true, active: "recruiter" });
  await page.route("**/recruiter/candidates/cand-s", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidate_id: "cand-s", profile_id: "p-s", full_name: "Zainab Farooq", target_role: "Frontend Developer", university: "LUMS",
        degree: "BS Computer Science", location: null, skills: ["Vue"], tech_stack: ["Vue"], projects: [], work_experience: [],
        verified_score: 79, profile_evidence_score: 70, academic_score: 80, consistency_score: 70, integrity_penalty: 0,
        is_shortlisted: false, has_active_invite: false, invite_status: null, is_sample: true, latest_report: null,
      }),
    })
  );
  await page.goto("/dashboard/company/candidate?candidateId=cand-s");
  await expect(page.getByRole("heading", { name: "Zainab Farooq" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("sample-badge")).toHaveCount(1);
});

// ---- Big-screen board (Task 12) ----

function boardEntry(rank: number, name: string, score: number, offline = false) {
  return {
    rank,
    display_name: name,
    role_label: "Frontend",
    verified_score: score,
    integrity_risk: "clean",
    graded_offline: offline,
  };
}

function boardBody(entries: unknown[], visitors = 3, lastFinished: string | null = "2026-12-08T09:32:00Z") {
  return { visitors_today: visitors, finished_today: entries.length, last_finished_at: lastFinished, entries };
}

test("board refreshes", async ({ page }) => {
  await page.clock.install();
  let calls = 0;
  await page.route("**/booth/board", (route) => {
    // The page itself lives at /booth/board; only mock the API call.
    if (route.request().resourceType() === "document") return route.fallback();
    calls += 1;
    const entries = [boardEntry(1, "Candidate #AAAAAA", 88, true)];
    if (calls >= 2) entries.push(boardEntry(2, "Candidate #BBBBBB", 71));
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(boardBody(entries, calls >= 2 ? 4 : 3)),
    });
  });
  await page.goto("/booth/board");
  await expect(page.getByText("3 visitors today")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Candidate #AAAAAA")).toBeVisible();
  await expect(page.getByText("offline grading")).toHaveCount(1);
  await expect(page.getByText(/^Last finished: \d{2}:\d{2}$/)).toBeVisible();
  await expect(page.getByText("Candidate #BBBBBB")).toHaveCount(0);
  await page.clock.runFor(10_500);
  await expect(page.getByText("Candidate #BBBBBB")).toBeVisible();
  await expect(page.getByText("4 visitors today")).toBeVisible();
});

test("board keeps the last data when a refresh fails", async ({ page }) => {
  await page.clock.install();
  let calls = 0;
  await page.route("**/booth/board", (route) => {
    // The page itself lives at /booth/board; only mock the API call.
    if (route.request().resourceType() === "document") return route.fallback();
    calls += 1;
    if (calls >= 2) return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(boardBody([boardEntry(1, "Candidate #AAAAAA", 88)])),
    });
  });
  await page.goto("/booth/board");
  await expect(page.getByText("Candidate #AAAAAA")).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(10_500);
  await expect.poll(() => calls).toBeGreaterThanOrEqual(2);
  await expect(page.getByText("Candidate #AAAAAA")).toBeVisible();
  await expect(page.getByText("3 visitors today")).toBeVisible();
});

test("board shows a singular visitor and hides last finished when nobody has finished", async ({ page }) => {
  await page.route("**/booth/board", (route) => {
    if (route.request().resourceType() === "document") return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(boardBody([], 1, null)),
    });
  });
  await page.goto("/booth/board");
  await expect(page.getByText("1 visitor today")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Last finished/)).toHaveCount(0);
});
