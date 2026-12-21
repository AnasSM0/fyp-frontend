import { expect, Page, test } from "@playwright/test";
import { demoLogin, expectCleanScreen } from "./helpers";

/**
 * Browser and camera integrity flags on the student results page and the recruiter
 * candidate report. Both APIs are mocked, so this needs only the frontend (demo fallback is fine).
 */

const CAMERA_LINE = "The camera was off for part or all of this assessment.";
const NO_FLAGS = "No browser or camera flags were recorded.";

function studentReport(reportJson: Record<string, unknown>) {
  return {
    id: "report-integrity-flags",
    session_id: "session-integrity-flags",
    candidate_id: "candidate-integrity-flags",
    ai_test_score: 72,
    technical_score: 70,
    communication_score: 70,
    problem_solving_score: 70,
    system_design_score: 70,
    code_quality_score: 70,
    project_quality_score: 70,
    academic_score: 80,
    integrity_score: 80,
    verified_score: 74,
    recruiter_summary: "Solid junior signals.",
    published: false,
    report_json: {
      summary: "Solid junior signals.",
      strengths: ["Clear API reasoning."],
      weaknesses: ["Edge cases."],
      question_wise_scores: [],
      ...reportJson,
    },
  };
}

async function mockStudentReport(page: Page, reportJson: Record<string, unknown>) {
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(studentReport(reportJson)) }),
  );
}

const CANDIDATE_ID = "cand-integrity-flags";

async function mockRecruiterCandidate(page: Page, latestReport: Record<string, unknown>) {
  await page.route(`**/recruiter/candidates/${CANDIDATE_ID}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidate_id: CANDIDATE_ID,
        profile_id: "profile-1",
        full_name: "Sam Candidate",
        target_role: "Backend Engineer",
        university: "Test University",
        degree: "BSc",
        location: null,
        skills: [],
        tech_stack: [],
        projects: [],
        work_experience: [],
        verified_score: 74,
        profile_evidence_score: 70,
        academic_score: 80,
        consistency_score: 70,
        integrity_penalty: 0,
        is_shortlisted: false,
        has_active_invite: false,
        invite_status: null,
        latest_report: {
          report_id: "r-1",
          assessment_session_id: "s-1",
          overall_score: 74,
          role_fit: null,
          summary: "Solid junior signals.",
          strengths: ["Clear API reasoning."],
          growth_areas: ["Edge cases."],
          question_feedback_preview: [],
          verified_skills: [],
          ...latestReport,
        },
      }),
    }),
  );
  await page.route(`**/recruiter/candidates/${CANDIDATE_ID}/transcript`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidate_id: CANDIDATE_ID,
        display_name: "Sam Candidate",
        report_id: "r-1",
        verified_score: 74,
        communication_summary: {
          ai_communication_score: 70,
          confidence_score: 60,
          confidence_label: "steady",
          clarity_score: 65,
          structure_score: 65,
          answers_analysed: 3,
          method: "test",
        },
        items: [],
      }),
    }),
  );
}

async function openRecruiterReport(page: Page) {
  await demoLogin(page, "recruiter");
  await page.goto(`/dashboard/company/candidate/report?candidateId=${CANDIDATE_ID}`);
  await expect(page.getByRole("heading", { name: "Integrity review" })).toBeVisible({ timeout: 60_000 });
}

test("results page lists flags", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page, {
    integrity_summary: { events_by_type: { CAMERA_DENIED: 1, PASTE_ATTEMPT: 3, CODE_SIMILARITY: 2 } },
  });
  await page.goto("/dashboard/student/results");
  const flags = page.getByTestId("integrity-flags");
  await expect(flags).toBeVisible({ timeout: 60_000 });
  await expect(flags.getByText("Camera off")).toBeVisible();
  await expect(flags.getByTestId("integrity-flag-CAMERA_DENIED")).toHaveText(/Camera off\s*1/);
  await expect(flags.getByTestId("integrity-flag-PASTE_ATTEMPT")).toHaveText(/Paste attempt\s*3/);
  await expect(flags.getByText("Similar to another candidate")).toHaveCount(0);
  await expect(flags.getByText("CODE_SIMILARITY")).toHaveCount(0);
  await expect(page.getByText(CAMERA_LINE)).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("results page for an old report without flags", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockStudentReport(page, {});
  await page.goto("/dashboard/student/results");
  await expect(page.getByTestId("integrity-flags")).toContainText(NO_FLAGS, { timeout: 60_000 });
  await expect(page.getByText(CAMERA_LINE)).toHaveCount(0);
  await expect(page.getByTestId("integrity-flags").getByRole("listitem")).toHaveCount(0);
});

test("recruiter report lists flags", async ({ page }) => {
  await mockRecruiterCandidate(page, {
    integrity_flags: { NO_FACE_DETECTED: 2 },
    integrity_evidence: [{ type: "PASTE_HEAVY", severity: "medium", explanation: "Most of one answer was pasted." }],
  });
  await openRecruiterReport(page);
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Integrity review" }) });
  await expect(section.getByTestId("integrity-flag-NO_FACE_DETECTED")).toHaveText(/No face visible\s*2/);
  await expect(section.getByText("Signals are for review and are not proof of misconduct.")).toBeVisible();
  // The flags come before the server evidence list.
  const flagsBox = await section.getByTestId("integrity-flags").boundingBox();
  const noteBox = await section.getByText("Most of one answer was pasted.").boundingBox();
  expect(flagsBox && noteBox && flagsBox.y < noteBox.y).toBeTruthy();
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("recruiter report for an old report without flags", async ({ page }) => {
  await mockRecruiterCandidate(page, {});
  await openRecruiterReport(page);
  await expect(page.getByTestId("integrity-flags")).toContainText(NO_FLAGS);
  await expect(page.getByText(/Something went wrong|Application error/i)).toHaveCount(0);
});
