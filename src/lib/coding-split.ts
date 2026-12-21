/**
 * The hidden-test / AI split of a runnable coding question's score, read from a
 * report row (`question_wise_scores` item or a recruiter transcript item). Counts
 * only: the backend never sends hidden test names, inputs or outputs.
 */
export interface CodingSplit {
  /** Hidden tests passed, or null when the tests could not be run. */
  testsPassed: number | null;
  testsTotal: number | null;
  /** The AI grade (30% of the question when the tests ran, all of it otherwise). */
  aiPart: number | null;
  /** The question score: 70% hidden tests + 30% AI, or the AI part alone. */
  combined: number | null;
  /** True when the tests could not be run and the AI part is the whole score. */
  notRun: boolean;
}

export const TESTS_NOT_RUN = "Tests could not be run";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

/** The split for a runnable coding row, or null for any other question. */
export function codingSplit(row: unknown): CodingSplit | null {
  const item = record(row);
  const tests = record(item.code_tests);
  const isCoding = count(item.ai_part) !== null || Object.keys(tests).length > 0;
  if (!isCoding) return null;
  const notRun = tests.ai_only === true || tests.status === "not_run";
  const testsTotal = notRun ? null : count(item.tests_total) ?? count(tests.total);
  const testsPassed = notRun || testsTotal === null ? null : count(item.tests_passed) ?? count(tests.passed);
  return {
    testsPassed,
    testsTotal,
    aiPart: count(item.ai_part),
    combined: count(item.combined),
    notRun,
  };
}

/** "Hidden tests: 9/13 passed", or the not-run note. */
export function hiddenTestsLabel(split: CodingSplit): string {
  if (split.notRun || split.testsTotal === null) return `${TESTS_NOT_RUN} (scored by the AI only)`;
  return `Hidden tests: ${split.testsPassed ?? 0}/${split.testsTotal} passed`;
}
