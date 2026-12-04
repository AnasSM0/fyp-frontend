import { expect, Page, test } from "@playwright/test";
import { demoLogin, expectCleanScreen } from "./helpers";

/**
 * The report shows a runnable coding question's two parts: the hidden tests and the
 * AI part, or "Tests could not be run" when the runner could not run them. The
 * report API is mocked, so this needs only the frontend (demo fallback is fine).
 */

const CODING_RAN = {
  assessment_question_id: "q-coding-ran",
  question_id: "q-coding-ran",
  question_text: "Write extract_bearer_token(header).",
  category: "coding",
  question_type: "coding",
  answer_status: "answered",
  score: 79,
  evaluation: { technical_accuracy: 65, problem_solving: 65, communication_clarity: 65, reasoning_depth: 65, code_quality: 65 },
  code_tests: { status: "failed", passed: 11, total: 13, language: "python", ai_only: false },
  tests_passed: 11,
  tests_total: 13,
  ai_part: 65,
  combined: 79,
};
const CODING_NOT_RUN = {
  ...CODING_RAN,
  assessment_question_id: "q-coding-not-run",
  question_id: "q-coding-not-run",
  question_text: "Write paginate(items, page, page_size).",
  score: 65,
  code_tests: { status: "not_run", passed: 0, total: 13, language: "python", ai_only: true, note: "Tests could not be run" },
  tests_passed: null,
  tests_total: null,
  ai_part: 65,
  combined: 65,
};
const WRITTEN = {
  assessment_question_id: "q-written",
  question_id: "q-written",
  question_text: "Explain how you would design an idempotent payment endpoint.",
  category: "api_design",
  question_type: "conceptual",
  answer_status: "answered",
  score: 70,
  evaluation: { technical_accuracy: 70, problem_solving: 70, communication_clarity: 70, reasoning_depth: 70, code_quality: 70 },
};

const REPORT = {
  id: "report-coding-split",
  session_id: "session-coding-split",
  candidate_id: "candidate-coding-split",
  ai_test_score: 72,
  technical_score: 70,
  communication_score: 70,
  problem_solving_score: 70,
  system_design_score: 70,
  code_quality_score: 70,
  project_quality_score: 70,
  academic_score: 80,
  integrity_score: 100,
  verified_score: 74,
  recruiter_summary: "Solid junior signals.",
  published: false,
  report_json: {
    summary: "Solid junior signals.",
    strengths: ["Clear API reasoning."],
    weaknesses: ["Edge cases."],
    question_wise_scores: [CODING_RAN, CODING_NOT_RUN, WRITTEN],
  },
};

async function mockReport(page: Page) {
  await page.route("**/evaluations/reports/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(REPORT) }),
  );
}

test("results page shows the hidden-test and AI parts of the coding question", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockReport(page);
  await page.goto("/dashboard/student/results");
  const splits = page.getByTestId("coding-split");
  await expect(splits).toHaveCount(2, { timeout: 60_000 });
  await expect(splits.nth(0)).toHaveText("Hidden tests: 11/13 passed · AI part 65/100");
  await expect(splits.nth(1)).toHaveText("Tests could not be run (scored by the AI only) · AI part 65/100");
  // The coding row shows the combined score (70% tests + 30% AI), not the AI average.
  const ranRow = page.getByRole("button", { name: /extract_bearer_token/ });
  await expect(ranRow).toContainText("79/100");
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("post-mortem shows the coding split and the not-run note", async ({ page }) => {
  await demoLogin(page, "candidate");
  await mockReport(page);
  await page.goto("/dashboard/student/results/post-mortem");
  const splits = page.getByTestId("coding-split");
  await expect(splits).toHaveCount(2, { timeout: 60_000 });
  await expect(splits.nth(0)).toHaveText(
    "Hidden tests: 11/13 passed · AI part: 65/100 · Combined (70% tests, 30% AI): 79/100",
  );
  await expect(splits.nth(1)).toHaveText("Tests could not be run (scored by the AI only) · AI part: 65/100");
});
