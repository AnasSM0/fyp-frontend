import { apiGet, apiPost } from "./client";
import { ApiError } from "./errors";
import { canUseDemoFallbackForError } from "./fallback";
import {
  AssessmentReportStatusResponse,
  BackendHealth,
  AssessmentSessionDetail,
  AssessmentSubmitResponse,
  CurrentQuestionResponse,
  RunCodeRequest,
  RunCodeResponse,
  StartAssessmentRequest,
  SubmitAssessmentAnswerRequest,
  SubmitAssessmentAnswerResponse,
} from "./types";

const ACTIVE_SESSION_KEY = "xlr8_active_assessment_session_id";
const FINISHED_SESSION_KEY = "xlr8_finished_assessment_session_id";
const LATEST_SESSION_CACHE_TTL_MS = 1500;

// Run Code can wait up to 20 s for a runner slot, then run (Java/C++ compile first):
// about 36 s worst case. A submit waits at most 15 s for its hidden tests plus the
// save and follow-up work. Both get more than the client's 30 s default.
export const RUN_CODE_TIMEOUT_MS = 45_000;
export const SUBMIT_ANSWER_TIMEOUT_MS = 45_000;
// /health probes Docker (`docker image ls`, up to 15 s when Docker is slow).
export const CODE_RUNNER_HEALTH_TIMEOUT_MS = 20_000;

export type CodeRunnerStatus = "ready" | "offline" | "unknown";

let latestSessionCache: { value: AssessmentSessionDetail | null; expiresAt: number } | null = null;
let latestSessionInFlight: Promise<AssessmentSessionDetail | null> | null = null;

function clearLatestSessionCache(): void {
  latestSessionCache = null;
  latestSessionInFlight = null;
}

/** Drops the in-memory latest-session cache (used by the full client reset). */
export function resetAssessmentCache(): void {
  clearLatestSessionCache();
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getStoredActiveAssessmentSessionId(): string | null {
  if (!canUseStorage()) return null;
  return window.localStorage.getItem(ACTIVE_SESSION_KEY);
}

export function setStoredActiveAssessmentSessionId(sessionId: string): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
}

export function clearStoredActiveAssessmentSessionId(): void {
  if (!canUseStorage()) return;
  window.localStorage.removeItem(ACTIVE_SESSION_KEY);
}

export function getStoredFinishedAssessmentSessionId(): string | null {
  if (!canUseStorage()) return null;
  return window.localStorage.getItem(FINISHED_SESSION_KEY);
}

export function setStoredFinishedAssessmentSessionId(sessionId: string): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(FINISHED_SESSION_KEY, sessionId);
}

export function canUseAssessmentDemoFallback(error: unknown): boolean {
  return canUseDemoFallbackForError(error);
}

export function assessmentErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in again to start or continue this assessment.";
    if (error.status === 403) return "Only candidate accounts can use the assessment flow.";
    if (error.status === 404) return "Assessment session not found. Start a new session from prep.";
    if (error.status === 409) return error.message || "Complete your candidate profile before starting assessment.";
    if (error.status === 422) return "Check your answer and try again.";
    if (error.status && error.status >= 500) return "Assessment service is temporarily unavailable.";
    return error.message || "Assessment request failed.";
  }
  return "Assessment request failed.";
}

export async function startAssessmentSession(
  payload: StartAssessmentRequest = {}
): Promise<AssessmentSessionDetail> {
  clearLatestSessionCache();
  const detail = await apiPost<AssessmentSessionDetail>("/assessments/sessions", payload);
  latestSessionCache = { value: detail, expiresAt: Date.now() + LATEST_SESSION_CACHE_TTL_MS };
  return detail;
}

export async function getLatestAssessmentSession(): Promise<AssessmentSessionDetail | null> {
  const now = Date.now();
  if (latestSessionCache && latestSessionCache.expiresAt > now) {
    return latestSessionCache.value;
  }
  if (latestSessionInFlight) {
    return latestSessionInFlight;
  }

  latestSessionInFlight = apiGet<AssessmentSessionDetail | null>("/assessments/sessions/me/latest")
    .then((detail) => {
      latestSessionCache = { value: detail, expiresAt: Date.now() + LATEST_SESSION_CACHE_TTL_MS };
      return detail;
    })
    .finally(() => {
      latestSessionInFlight = null;
    });
  return latestSessionInFlight;
}

export async function getAssessmentSession(sessionId: string): Promise<AssessmentSessionDetail> {
  return apiGet<AssessmentSessionDetail>(`/assessments/sessions/${sessionId}`);
}

export async function getCurrentQuestion(sessionId: string): Promise<CurrentQuestionResponse> {
  return apiGet<CurrentQuestionResponse>(`/assessments/sessions/${sessionId}/current-question`);
}

export async function submitAssessmentAnswer(
  sessionId: string,
  payload: SubmitAssessmentAnswerRequest
): Promise<SubmitAssessmentAnswerResponse> {
  clearLatestSessionCache();
  return apiPost<SubmitAssessmentAnswerResponse>(`/assessments/sessions/${sessionId}/answers`, payload, {
    timeoutMs: SUBMIT_ANSWER_TIMEOUT_MS,
  });
}

export async function runAssessmentCode(
  sessionId: string,
  questionId: string,
  payload: RunCodeRequest
): Promise<RunCodeResponse> {
  return apiPost<RunCodeResponse>(
    `/assessments/sessions/${sessionId}/questions/${questionId}/run-code`,
    payload,
    { timeoutMs: RUN_CODE_TIMEOUT_MS }
  );
}

/**
 * The code runner's state from /health. A slow or failed check is "unknown", not
 * "offline": Run Code stays usable and the caller checks again. Only the backend
 * saying "offline" (or a run answering "offline") disables Run Code.
 */
export async function getCodeRunnerStatus(): Promise<CodeRunnerStatus> {
  try {
    const health = await apiGet<BackendHealth>("/health", {
      auth: false,
      timeoutMs: CODE_RUNNER_HEALTH_TIMEOUT_MS,
    });
    if (health?.code_runner === "ready") return "ready";
    if (health?.code_runner === "offline") return "offline";
    return "unknown";
  } catch {
    return "unknown";
  }
}

export async function finishAssessmentSession(sessionId: string): Promise<AssessmentSessionDetail> {
  clearLatestSessionCache();
  const detail = await apiPost<AssessmentSessionDetail>(`/assessments/sessions/${sessionId}/finish`, {});
  latestSessionCache = { value: detail, expiresAt: Date.now() + LATEST_SESSION_CACHE_TTL_MS };
  return detail;
}

export async function submitAssessmentForReport(sessionId: string): Promise<AssessmentSubmitResponse> {
  clearLatestSessionCache();
  return apiPost<AssessmentSubmitResponse>(`/api/v1/assessment/sessions/${sessionId}/submit`, {});
}

export async function getAssessmentReportStatus(sessionId: string): Promise<AssessmentReportStatusResponse> {
  return apiGet<AssessmentReportStatusResponse>(`/api/v1/assessment/sessions/${sessionId}/report/status`);
}

export async function retryAssessmentReport(sessionId: string): Promise<AssessmentSubmitResponse> {
  clearLatestSessionCache();
  return apiPost<AssessmentSubmitResponse>(`/api/v1/assessment/sessions/${sessionId}/report/retry`, {});
}
