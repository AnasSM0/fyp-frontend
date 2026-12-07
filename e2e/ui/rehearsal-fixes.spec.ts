import { expect, Page, test } from "@playwright/test";
import { demoLogin, passCameraConsent } from "./helpers";

/**
 * Problems found in the 2026-12-06 demo rehearsal: what the student is told about
 * integrity, the anonymous avatar, and the name reveal after an invite. APIs are mocked,
 * so this needs only the frontend (demo fallback is fine).
 */

function studentReport(overrides: Record<string, unknown>, reportJson: Record<string, unknown>) {
  return {
    id: "report-rehearsal",
    session_id: "session-rehearsal",
    candidate_id: "candidate-rehearsal",
    ai_test_score: 73,
    technical_score: 70,
    communication_score: 70,
    problem_solving_score: 70,
    system_design_score: 70,
    code_quality_score: 70,
    project_quality_score: 70,
    academic_score: 92,
    integrity_score: 62,
    verified_score: 71,
    recruiter_summary: "Solid junior signals.",
    published: false,
    ...overrides,
    report_json: {
      summary: "Solid junior signals.",
      strengths: ["Clear API reasoning."],
      weaknesses: ["Edge cases."],
      question_wise_scores: [],
      integrity_penalty: 8,
      integrity_summary: { risk_level: "high", events_by_type: { CAMERA_DENIED: 1, FAST_RESPONSE_ANOMALY: 2 } },
      ...reportJson,
    },
  };
}

async function mockStudentReport(page: Page, overrides: Record<string, unknown> = {}, reportJson: Record<string, unknown> = {}) {
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(studentReport(overrides, reportJson)) }),
  );
}

const SPEED_NOTE = "An answer over 300 characters was typed faster than a person types.";

test("student sees the answer-speed signals that lowered integrity", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page, {}, {
    integrity_evidence: [{ type: "FAST_RESPONSE_ANOMALY", severity: "medium", explanation: SPEED_NOTE }],
  });
  await page.goto("/dashboard/student/results");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Integrity flags" }) });
  await expect(section).toBeVisible({ timeout: 60_000 });
  await expect(section.getByText("Camera off")).toBeVisible();
  await expect(section.getByText(/Answer speed/)).toBeVisible();
  await expect(section.getByText(SPEED_NOTE)).toBeVisible();
  await expect(page.getByText(/Tab switches, focus loss and paste events/)).toHaveCount(0);
});

test("integrity card agrees with the integrity risk level", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page);
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("heading", { name: "What your score means" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/integrity signal is solid/i)).toHaveCount(0);
  await expect(page.getByText(/high integrity risk/i).first()).toBeVisible();
});

test("integrity card for a clean assessment", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page, { integrity_score: 100 }, { integrity_penalty: 0, integrity_summary: { risk_level: "clean", events_by_type: {} } });
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("heading", { name: "What your score means" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("No integrity concerns were recorded.")).toBeVisible();
});

test("one copy attempt is not 'no concerns'", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page, { integrity_score: 99 }, { integrity_penalty: 0, integrity_summary: { risk_level: "clean", events_by_type: { COPY_ATTEMPT: 1 } } });
  await page.goto("/dashboard/student/results");
  await expect(page.getByRole("heading", { name: "What your score means" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Only minor integrity signals were recorded.")).toBeVisible();
  await expect(page.getByText("No integrity concerns were recorded.")).toHaveCount(0);
});

const CANDIDATE_ID = "cand-rehearsal";
const ALIAS = "Candidate #5FCB95";

function recruiterProfile(fullName: string, identityHidden: boolean, hasInvite: boolean) {
  return {
    candidate_id: CANDIDATE_ID,
    profile_id: "profile-1",
    full_name: fullName,
    identity_hidden: identityHidden,
    target_role: "Full Stack Engineer",
    university: "Test University",
    degree: "BSc",
    location: null,
    skills: ["React"],
    tech_stack: ["React"],
    projects: [],
    work_experience: [],
    verified_score: 71,
    profile_evidence_score: 70,
    academic_score: 92,
    consistency_score: 70,
    integrity_penalty: 8,
    is_shortlisted: false,
    has_active_invite: hasInvite,
    invite_status: hasInvite ? "pending" : null,
    latest_report: null,
  };
}

test("anonymous avatar shows no initials", async ({ page }) => {
  await page.route(`**/recruiter/candidates/${CANDIDATE_ID}`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(recruiterProfile(ALIAS, true, false)) }),
  );
  await demoLogin(page, "recruiter");
  await page.goto(`/dashboard/company/candidate?candidateId=${CANDIDATE_ID}`);
  const avatar = page.getByTestId("candidate-avatar");
  await expect(avatar).toBeVisible({ timeout: 60_000 });
  await expect(avatar).not.toContainText("C#");
  await expect(avatar).toHaveAttribute("aria-label", "Anonymous candidate");
});

test("name shows right after the invite is sent", async ({ page }) => {
  let invited = false;
  await page.route(`**/recruiter/candidates/${CANDIDATE_ID}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(invited ? recruiterProfile("Alex Chen", false, true) : recruiterProfile(ALIAS, true, false)),
    }),
  );
  await page.route("**/recruiter/invites", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    invited = true;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ id: "invite-1", candidate_id: CANDIDATE_ID, status: "pending" }),
    });
  });
  await demoLogin(page, "recruiter");
  await page.goto(`/dashboard/company/candidate?candidateId=${CANDIDATE_ID}`);
  await expect(page.getByRole("heading", { level: 1, name: ALIAS })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Invite to Interview" }).click();
  await page.getByRole("button", { name: "Send Interview Request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen" })).toBeVisible();
  await expect(page.getByTestId("candidate-avatar")).toHaveText("AC");
});

test("Discover card shows the name right after the invite is sent", async ({ page }) => {
  let invited = false;
  const searchItem = {
    candidate_id: CANDIDATE_ID,
    profile_id: "profile-1",
    full_name: ALIAS,
    target_role: "Full Stack Engineer",
    university: "Test University",
    degree: "BSc",
    location: null,
    skills: ["React"],
    tech_stack: ["React"],
    verified_score: 71,
    semantic_match_percent: 45,
    match_explanation: "Verified candidate profile.",
    assessment_status: "completed",
    profile_status: "published",
    is_shortlisted: true,
    has_active_invite: false,
    invite_status: null,
    latest_report_id: null,
  };
  await page.route("**/recruiter/shortlist", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [searchItem], total: 1, page: 1, page_size: 20, matching_mode: "keyword_fallback" }),
    }),
  );
  await page.route(`**/recruiter/candidates/${CANDIDATE_ID}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(invited ? recruiterProfile("Alex Chen", false, true) : recruiterProfile(ALIAS, true, false)),
    }),
  );
  await page.route("**/recruiter/invites", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    invited = true;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ id: "invite-1", candidate_id: CANDIDATE_ID, status: "pending" }),
    });
  });
  await demoLogin(page, "recruiter");
  await page.goto("/dashboard/company/saved");
  await expect(page.getByRole("heading", { level: 2, name: ALIAS })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await page.getByRole("button", { name: "Send Interview Request" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Alex Chen" })).toBeVisible();
});


// Task 9: honest labelling shows with booth mode off, and the budget note never asks the booth API.

test("booth off: provider line shows and the usage endpoint is never called", async ({ page }) => {
  test.skip((await page.request.get("/booth")).status() !== 404, "needs booth mode off");
  let usageCalls = 0;
  await page.route("**/booth/usage", (route) => {
    usageCalls += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await demoLogin(page, "candidate");
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        studentReport({}, { provider_metadata: { actual_provider: "deepseek", fallback_used: false, warnings: [] } })
      ),
    })
  );
  await page.goto("/dashboard/student/results");
  await expect(page.getByTestId("provider-line")).toHaveText("Graded by DeepSeek", { timeout: 60_000 });
  await page.goto("/dashboard/student/interview");
  await passCameraConsent(page);
  await expect(page.locator("header .font-mono").first()).toHaveText(/\d{2}:\d{2}/, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(usageCalls).toBe(0);
});
