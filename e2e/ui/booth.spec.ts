import { expect, Page, test } from "@playwright/test";
import { demoLogin } from "./helpers";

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
  await page.waitForURL(/\/login/, { timeout: 30_000 });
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
