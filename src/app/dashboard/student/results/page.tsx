"use client";

import { IntegrityEvidenceList, VerifiedSkillChips } from "@/components/dashboard/assessment-evidence";
import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";
import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import {
  CheckCircle2, TrendingUp, Brain, ChevronDown, ChevronUp,
  ArrowRight, RefreshCw,
  Share2, Target, Users
} from "lucide-react";
import { useDemoState } from "@/components/providers/demo-provider";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { DEMO_PRESETS } from "@/lib/demo-data";
import { AnimatedCounter, ScoreBar } from "@/components/ui/animated-counter";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import {
  canUseEmbeddingDemoFallback,
  getCandidateEmbeddingStatus,
} from "@/lib/api/embedding-service";
import {
  canUseEvaluationDemoFallback,
  evaluationErrorMessage,
  evaluationRetryAfterSeconds,
  evaluationUnavailableDetails,
  getEvaluationReportBySession,
  getLatestEvaluationReport,
  isAiEvaluationUnavailable,
  isEvaluationReportMissing,
  publishEvaluationReport,
} from "@/lib/api/evaluation-service";
import {
  CandidateEmbeddingStatus,
  CandidateProfile,
  AssessmentReportStatusResponse,
  EvaluationReportDetail,
} from "@/lib/api/types";
import {
  getAssessmentReportStatus,
  retryAssessmentReport,
} from "@/lib/api/assessment-service";
import { IntegrityFlagList } from "@/components/dashboard/integrity-flags";
import { RecruiterSwitch } from "@/components/booth/recruiter-switch";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { codingSplit, CodingSplit, hiddenTestsLabel } from "@/lib/coding-split";
import { reportToResultsDisplayData } from "@/lib/report-display-adapter";
import { providerStatusText } from "@/lib/candidate-view-adapters";
import {
  canUseProfileDemoFallback,
  getCandidateProfile,
} from "@/lib/api/profile-service";

function questionRubricMetadata(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => {
    const question = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return {
      question: typeof question.question_text === "string" ? question.question_text : `Question ${index + 1}`,
      rubric_document_ids: question.rubric_document_ids,
      rubric_titles: question.rubric_titles,
    };
  });
}

const AUTO_PUBLISH_POLL_MS = 2500;
const AUTO_PUBLISH_WAIT_MS = 60_000;

type ReportLoadState ="loading" | "analyzing" | "ready" | "fallback" | "empty" | "error";
type PublishState = "idle" | "publishing" | "success" | "error";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function clampScore(value: unknown, fallback = 0): number {
  const score = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function resultStatus(score: number) {
  if (score >= 80) {
    return {
      label: "Strong",
      eligibility: "Eligible to publish",
      tone: "text-emerald-700 bg-emerald-500/10 border-emerald-500/25 dark:text-emerald-300",
      summary: "You are showing a strong verified signal for junior-to-mid opportunities.",
    };
  }
  if (score >= 60) {
    return {
      label: "Passed",
      eligibility: "Eligible to publish",
      tone: "text-[var(--color-text-primary)] bg-[var(--color-bg-secondary)] border-transparent",
      summary: "You are hire-ready for junior roles, with clear areas to keep improving.",
    };
  }
  return {
    label: "Needs Improvement",
    eligibility: "Retake recommended",
    tone: "text-amber-700 bg-amber-500/10 border-amber-500/25 dark:text-amber-300",
    summary: "You have useful evidence, but should strengthen weak areas before publishing widely.",
  };
}

/**
 * Same bands as the backend's integrity risk level (integrity_service.py), so the card never contradicts it.
 * "No concerns" only when nothing was recorded: one copy attempt still scores 99.
 */
function integrityExplanation(score: number, eventCount: number | null): string {
  if (eventCount === 0 || (eventCount === null && score >= 95)) return "No integrity concerns were recorded.";
  if (score >= 85) return "Only minor integrity signals were recorded.";
  if (score >= 70) return "Moderate integrity risk: recruiters may review the flags below.";
  return "High integrity risk: recruiters will review the flags below before relying on your score.";
}

/** Integrity events in a report, or null when the report does not say. */
function integrityEventCount(report: EvaluationReportDetail | null): number | null {
  const byType = asRecord(asRecord(report?.report_json.integrity_summary).events_by_type);
  const counts = Object.values(byType).filter((value): value is number => typeof value === "number");
  if (!report?.report_json.integrity_summary) return null;
  return counts.reduce((sum, value) => sum + value, 0);
}

function scoreExplanation(label: string, score: number, eventCount: number | null = null): string {
  if (label === "Integrity" || label === "AI Integrity") return integrityExplanation(score, eventCount);
  const band = score >= 80 ? "strong" : score >= 60 ? "solid" : "needs more evidence";
  const explanations: Record<string, string> = {
    "Technical Accuracy": `Your technical answer quality is ${band}.`,
    "Problem Solving": `Your approach to breaking down problems is ${band}.`,
    "System Design": `Your design tradeoff and architecture evidence is ${band}.`,
    Communication: `Your explanation clarity is ${band}.`,
    "Code Quality": `Your code structure and implementation evidence is ${band}.`,
  };
  return explanations[label] ?? `This area is ${band}.`;
}

function questionReviews(
  report: EvaluationReportDetail | null,
  data: {
    overallScore: number;
    transcript: readonly { q: string; score: number; summary: string; ai: string }[];
  }
) {
  const raw = Array.isArray(report?.report_json.question_wise_scores)
    ? report?.report_json.question_wise_scores
    : [];
  if (raw.length) {
    return raw.map((item, index) => {
      const question = asRecord(item);
      const evaluation = asRecord(question.evaluation);
      const answerStatus = typeof question.answer_status === "string" ? question.answer_status : "answered";
      const covered = asStringArray(evaluation.expected_concepts_covered);
      const missing = asStringArray(evaluation.missing_concepts);
      const feedback = typeof evaluation.short_feedback === "string"
        ? evaluation.short_feedback
        : "Reviewed against the assessment rubric.";
      const scoreParts = [
        evaluation.technical_accuracy,
        evaluation.problem_solving,
        evaluation.communication_clarity,
        evaluation.reasoning_depth,
        evaluation.code_quality,
      ].filter((value): value is number => typeof value === "number");
      const coding = codingSplit(question);
      const aiScore = clampScore(
        scoreParts.length
          ? scoreParts.reduce((sum, value) => sum + value, 0) / scoreParts.length
          : data.overallScore,
        data.overallScore
      );
      // A runnable coding question's score is the backend's 70% hidden tests + 30% AI.
      const score = coding?.combined != null ? clampScore(coding.combined, aiScore) : aiScore;
      return {
        question: typeof question.question_text === "string" ? question.question_text : `Question ${index + 1}`,
        score,
        coding,
        skill: typeof question.category === "string" ? question.category.replaceAll("_", " ") : "Assessment skill",
        wentWell: answerStatus === "answered"
          ? (covered.length ? covered.join(", ") : feedback)
          : "Insufficient response provided.",
        missing: missing.length ? missing.join(", ") : answerStatus.replaceAll("_", " "),
        improve: answerStatus !== "answered"
          ? "Review the expected concepts and attempt a complete answer before retaking."
          : missing.length
          ? `Practice ${missing.slice(0, 2).join(" and ")} with a concrete example.`
          : "Keep giving specific examples and explain tradeoffs clearly.",
      };
    });
  }

  return data.transcript.map((item, index) => ({
    question: item.q || `Question ${index + 1}`,
    score: item.score,
    skill: "Assessment skill",
    wentWell: item.summary,
    missing: item.ai,
    improve: "Use concrete examples, name tradeoffs, and connect the answer to the role.",
    coding: null as CodingSplit | null,
  }));
}

function frontendProviderDebugMetadata(extra: Record<string, unknown> = {}) {
  const base = {
    frontend_selected_provider: "backend-default",
    frontend_provider_header_sent: false,
    backend_default_provider: null,
    selected_provider: null,
    actual_provider: null,
    model: null,
    total_ai_calls: null,
    deepseek_calls: null,
    gemini_calls: null,
    openrouter_calls: null,
    nvidia_calls: null,
    embedding_calls: null,
    prompt_chars: null,
    status_code: null,
    reason: null,
    retry_after_seconds: null,
    fallback_skipped: null,
    generation_in_flight: false,
    report_generation_id: null,
  };
  if (typeof window === "undefined") return { ...base, ...extra };
  const explicitlySelected = window.localStorage.getItem("dev_ai_provider_explicit") === "true";
  const selectedProvider = explicitlySelected ? (window.localStorage.getItem("dev_ai_provider") || "").trim() : "";
  return {
    ...base,
    frontend_selected_provider: selectedProvider || "backend-default",
    frontend_provider_header_sent: Boolean(selectedProvider && explicitlySelected),
    ...extra,
  };
}

function reportGenerationDebugMetadata(
  report: EvaluationReportDetail,
  extra: Record<string, unknown> = {}
) {
  const providerMetadata = asRecord(report.report_json.provider_metadata);
  const aiCallSummary = asRecord(report.report_json.ai_call_summary);
  return frontendProviderDebugMetadata({
    backend_default_provider: report.report_json.backend_default_provider,
    selected_provider: report.report_json.selected_provider ?? providerMetadata.requested_provider,
    actual_provider: providerMetadata.actual_provider,
    model: providerMetadata.model,
    total_ai_calls: aiCallSummary.total_ai_calls,
    deepseek_calls: aiCallSummary.deepseek_calls,
    gemini_calls: aiCallSummary.gemini_calls,
    openrouter_calls: aiCallSummary.openrouter_calls,
    nvidia_calls: aiCallSummary.nvidia_calls,
    embedding_calls: aiCallSummary.embedding_calls,
    prompt_chars: aiCallSummary.prompt_chars,
    status_code: 200,
    reason: aiCallSummary.reason,
    retry_after_seconds: null,
    fallback_skipped: providerMetadata.fallback_skipped,
    generation_in_flight: false,
    report_generation_id: aiCallSummary.report_generation_id,
    ...extra,
  });
}

async function waitForReportStatus(
  sessionId: string,
  shouldCancel: () => boolean,
  onStatus: (status: AssessmentReportStatusResponse, elapsedMs: number) => void
): Promise<{ report: EvaluationReportDetail | null; status: AssessmentReportStatusResponse | null }> {
  const startedAt = Date.now();
  while (!shouldCancel()) {
    const status = await getAssessmentReportStatus(sessionId);
    if (shouldCancel()) return { report: null, status };
    onStatus(status, Date.now() - startedAt);

    if (status.status === "report_ready") {
      return { report: await getEvaluationReportBySession(sessionId), status };
    }
    if (status.status === "report_failed" || (status.status === "submitted" && status.retryable)) {
      return { report: null, status };
    }

    await sleep(2500);
  }
  return { report: null, status: null };
}

export default function ResultsPage() {
  const { performance } = useDemoState();
  const { profilePublished, publishProfile, markReportReviewed } = useMarketplaceStore();
  const [backendReport, setBackendReport] = useState<EvaluationReportDetail | null>(null);
  const [candidateProfile, setCandidateProfile] = useState<CandidateProfile | null>(null);
  const [embeddingStatus, setEmbeddingStatus] = useState<CandidateEmbeddingStatus | null>(null);
  const [reportLoadState, setReportLoadState] = useState<ReportLoadState>("loading");
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [publishState, setPublishState] = useState<PublishState>("idle");
  const [publishMessage, setPublishMessage] = useState<string | null>(null);
  const [openQ, setOpenQ] = useState<number | null>(null);
  const [reportShared, setReportShared] = useState(false);
  const [reportCanRetry, setReportCanRetry] = useState(false);
  const [reportRetryAfterSeconds, setReportRetryAfterSeconds] = useState<number | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState<number | null>(null);
  const [reportRetryNonce, setReportRetryNonce] = useState(0);
  const [reportDebugInfo, setReportDebugInfo] = useState<Record<string, unknown> | null>(null);
  const retryInFlightRef = useRef(false);
  const boothVisit = useBoothVisit();

  const isDemoFallbackReport = reportLoadState === "fallback";
  const backendDisplayData = backendReport ? reportToResultsDisplayData(backendReport) : null;
  const data = backendDisplayData ?? (isDemoFallbackReport ? DEMO_PRESETS[performance] : null);
  const providerLine = providerStatusText(backendDisplayData?.providerMetadata);
  const effectiveProfilePublished = backendReport ? backendReport.published : isDemoFallbackReport ? profilePublished : false;
  const ringColor = data ? (data.overallScore >= 80 ? "#8b5cf6" : data.overallScore >= 60 ? "#f59e0b" : "#f43f5e") : "#8b5cf6";
  // Verified Score = 70% AI assessment + 30% GPA - integrity penalty (backend scoring_service.py).
  const decisionTrace = backendReport
    ? [
        {
          label: `AI assessment: ${Math.round(backendReport.ai_test_score)}/100`,
          weight: "70%",
          reasoning:
            "Technical depth, problem solving, reasoning, system design and code quality across your answers, scored by the AI evaluator.",
        },
        {
          label: `GPA: ${Math.round(backendReport.academic_score)}/100`,
          weight: "30%",
          reasoning: "Your GPA as a percentage of its scale. Update it in your profile and existing reports are re-scored.",
        },
        {
          label: `Integrity: ${Math.round(backendReport.integrity_score)}/100`,
          weight: `-${backendReport.report_json.integrity_penalty ?? 0} pts`,
          reasoning: "Camera, copy and paste, focus and answer-speed flags during the assessment can reduce the score by up to 15 points.",
        },
      ]
    : data
      ? [
          { label: "AI assessment", weight: "70%", reasoning: "Demo fallback: no backend report is loaded." },
          { label: "GPA", weight: "30%", reasoning: "Demo fallback: no backend report is loaded." },
        ]
      : [];
  const reportDebugMetadata = backendReport
    ? {
        ...reportGenerationDebugMetadata(backendReport),
        rubric_retrieval_summary: backendReport.report_json.rubric_retrieval_summary,
        rubric_document_ids_used: backendReport.report_json.rubric_document_ids_used,
        question_rubrics: questionRubricMetadata(backendReport.report_json.question_wise_scores),
        embedding_status: embeddingStatus
          ? {
              has_embedding: embeddingStatus.has_embedding,
              profile_visible: embeddingStatus.profile_visible,
              latest_published_report_id: embeddingStatus.latest_published_report_id,
              embedding_provider: embeddingStatus.embedding?.embedding_provider,
              embedding_model: embeddingStatus.embedding?.embedding_model,
              embedding_dimensions: embeddingStatus.embedding?.embedding_dimensions,
              fallback_used: embeddingStatus.embedding?.fallback_used,
            }
          : null,
      }
    : null;

  useEffect(() => {
    let cancelled = false;

    async function loadReport() {
      setReportLoadState("loading");
      setReportMessage(null);
      setReportCanRetry(false);
      setReportRetryAfterSeconds(null);
      setCooldownRemaining(null);
      setReportDebugInfo(frontendProviderDebugMetadata({ status: "loading" }));

      try {
        const sessionId = new URLSearchParams(window.location.search).get("sessionId");
        let report: EvaluationReportDetail | null = null;

        if (sessionId) {
          try {
            report = await getEvaluationReportBySession(sessionId);
          } catch (error) {
            if (!isEvaluationReportMissing(error)) throw error;
            if (cancelled) return;
            setReportLoadState("analyzing");
            setReportMessage("Assessment submitted successfully. Generating your verified AI evaluation report...");
            const result = await waitForReportStatus(sessionId, () => cancelled, (status, elapsedMs) => {
              setReportLoadState(status.status === "report_failed" ? "error" : "analyzing");
              setReportCanRetry(status.retryable);
              const generationInFlight = status.status === "report_generating" || status.status === "report_queued";
              setReportMessage(
                generationInFlight && elapsedMs >= 15000
                  ? "Your report is being generated in the background. You may continue using the platform and return later."
                  : status.error || status.progress_message
              );
              setReportDebugInfo(frontendProviderDebugMetadata({
                source: "results_page",
                session_id: sessionId,
                status: status.status,
                report_id: status.report_id,
                retryable: status.retryable,
                reason: status.error,
                generation_in_flight: generationInFlight,
                generation_elapsed_ms: elapsedMs,
              }));
            });
            if (cancelled) return;
            if (result.status?.status === "report_failed" || result.status?.retryable) {
              setBackendReport(null);
              setReportLoadState("error");
              setReportCanRetry(result.status.retryable);
              setReportMessage(result.status.error || result.status.progress_message);
              return;
            }
            report = result.report;
            if (!report) return;
          }
        } else {
          report = await getLatestEvaluationReport();
          if (!report) {
            if (cancelled) return;
            setBackendReport(null);
            setReportLoadState("empty");
            setReportMessage("No assessment report yet. Complete an assessment to generate your verified backend report.");
            return;
          }
        }

        if (cancelled) return;
        setBackendReport(report);
        setReportLoadState("ready");
        setReportMessage(null);
        setReportDebugInfo(reportGenerationDebugMetadata(report, { status: "ready", session_id: report.session_id }));
        markReportReviewed();
        if (report.published) publishProfile();
      } catch (error) {
        if (cancelled) return;
        if (isEvaluationReportMissing(error)) {
          setBackendReport(null);
          setReportLoadState("empty");
          setReportMessage("No assessment report yet. Start an assessment to generate your verified backend report.");
          return;
        }
        if (isAiEvaluationUnavailable(error)) {
          const retryAfter = evaluationRetryAfterSeconds(error);
          const details = evaluationUnavailableDetails(error);
          setBackendReport(null);
          setReportLoadState("error");
          setReportCanRetry(true);
          setReportRetryAfterSeconds(retryAfter);
          setCooldownRemaining(retryAfter);
          setReportMessage(evaluationErrorMessage(error));
          const providerMetadata = asRecord(details.provider_metadata);
          setReportDebugInfo(frontendProviderDebugMetadata({
            status_code: asRecord(details).status_code ?? 429,
            reason: details.reason,
            provider: details.provider,
            backend_default_provider: details.backend_default_provider,
            selected_provider: details.selected_provider ?? details.provider,
            actual_provider: providerMetadata.actual_provider,
            model: details.model,
            total_ai_calls: details.total_ai_calls,
            deepseek_calls: details.deepseek_calls,
            gemini_calls: details.gemini_calls,
            openrouter_calls: details.openrouter_calls,
            nvidia_calls: details.nvidia_calls,
            embedding_calls: details.embedding_calls,
            prompt_chars: details.prompt_chars,
            retry_after_seconds: details.retry_after_seconds,
            retryable: details.retryable,
            fallback_skipped: details.fallback_skipped,
            generation_in_flight: false,
            report_generation_id: details.report_generation_id,
          }));
          return;
        }
        if (canUseEvaluationDemoFallback(error)) {
          setBackendReport(null);
          setReportLoadState("fallback");
          setReportMessage("Backend unavailable. Demo fallback mode is showing local report data.");
          markReportReviewed();
          return;
        }
        setReportLoadState("error");
        setReportMessage(evaluationErrorMessage(error));
      } finally {
        if (!cancelled) retryInFlightRef.current = false;
      }
    }

    loadReport();

    return () => {
      cancelled = true;
    };
  }, [markReportReviewed, publishProfile, reportRetryNonce]);

  // Booth quick path: the backend publishes right after the report is ready, which can lag the
  // report itself (or fail quietly). Re-read for up to a minute, then offer a manual publish.
  const awaitingAutoPublish =
    boothVisit?.path === "quick" && reportLoadState === "ready" && backendReport !== null && !backendReport.published;
  const [autoPublishExpired, setAutoPublishExpired] = useState(false);
  useEffect(() => {
    if (!awaitingAutoPublish) return;
    let cancelled = false;
    const startedAt = Date.now();
    const sessionId = new URLSearchParams(window.location.search).get("sessionId");
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt >= AUTO_PUBLISH_WAIT_MS) {
        window.clearInterval(timer);
        if (!cancelled) setAutoPublishExpired(true);
        return;
      }
      try {
        const latest = sessionId ? await getEvaluationReportBySession(sessionId) : await getLatestEvaluationReport();
        if (cancelled || !latest?.published) return;
        window.clearInterval(timer);
        setBackendReport(latest);
        publishProfile();
      } catch {
        // Keep waiting; the next tick tries again.
      }
    }, AUTO_PUBLISH_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [awaitingAutoPublish, publishProfile]);

  useEffect(() => {
    if (cooldownRemaining === null || cooldownRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownRemaining((value) => {
        if (value === null || value <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownRemaining]);

  useEffect(() => {
    let cancelled = false;
    async function loadProfile() {
      try {
        const profile = await getCandidateProfile();
        if (!cancelled) setCandidateProfile(profile);
      } catch (error) {
        if (!cancelled && !canUseProfileDemoFallback(error)) {
          setCandidateProfile(null);
        }
      }
    }
    loadProfile();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Resolves true when the profile ended up published. */
  const handlePublishReport = async (): Promise<boolean> => {
    if (publishState === "publishing") return false;
    setPublishState("publishing");
    setPublishMessage(null);

    if (!backendReport) {
      if (isDemoFallbackReport) {
        publishProfile();
        setPublishState("success");
        setPublishMessage("Demo fallback profile published locally because the backend is unavailable.");
        return true;
      }
      setPublishState("error");
      setPublishMessage("No backend report is available to publish. Complete an assessment first.");
      return false;
    }

    try {
      const response = await publishEvaluationReport(backendReport.id);
      setBackendReport(response.report);
      publishProfile();
      setPublishState("success");
      setPublishMessage("Your verified profile is published and ready for recruiter discovery.");

      try {
        const status = await getCandidateEmbeddingStatus();
        setEmbeddingStatus(status);
      } catch (error) {
        if (!canUseEmbeddingDemoFallback(error)) {
          setPublishMessage("Profile published. Discovery embedding status could not be refreshed.");
        }
      }
      return true;
    } catch (error) {
      if (canUseEvaluationDemoFallback(error)) {
        publishProfile();
        setPublishState("success");
        setPublishMessage("Backend unavailable. Demo fallback publish state saved locally.");
        return true;
      }
      setPublishState("error");
      setPublishMessage(evaluationErrorMessage(error));
      return false;
    }
  };

  const handleRetryReportGeneration = async () => {
    if (cooldownRemaining !== null && cooldownRemaining > 0) return;
    if (retryInFlightRef.current || reportLoadState === "analyzing" || reportLoadState === "loading") return;
    const sessionId = new URLSearchParams(window.location.search).get("sessionId");
    if (!sessionId) return;
    retryInFlightRef.current = true;
    try {
      await retryAssessmentReport(sessionId);
      setBackendReport(null);
      setReportLoadState("analyzing");
      setReportCanRetry(false);
      setReportMessage("Assessment submitted successfully. Generating your verified AI evaluation report...");
      setReportDebugInfo(frontendProviderDebugMetadata({
        source: "retry_button",
        session_id: sessionId,
        generation_in_flight: true,
      }));
      setReportRetryNonce((value) => value + 1);
    } catch (error) {
      if (canUseEvaluationDemoFallback(error)) {
        setBackendReport(null);
        setReportLoadState("fallback");
        setReportMessage("Backend unavailable. Demo fallback mode is showing local report data.");
      } else {
        setReportLoadState("error");
        setReportCanRetry(true);
        setReportMessage(evaluationErrorMessage(error));
      }
      retryInFlightRef.current = false;
    }
  };

  if (!data) {
    const isBusy = reportLoadState === "loading" || reportLoadState === "analyzing";
    const reportStatusCode = typeof reportDebugInfo?.status_code === "number" ? reportDebugInfo.status_code : null;
    const isRateLimited = reportCanRetry && (reportStatusCode === 429 || reportRetryAfterSeconds !== null);
    const isUnavailable = reportCanRetry && reportStatusCode === 503;
    const title =
      reportLoadState === "analyzing"
        ? "Generating Your Assessment Report"
        : reportLoadState === "loading"
          ? "Loading Assessment Report"
        : reportLoadState === "error"
          ? isRateLimited
            ? "AI provider rate limit reached"
            : isUnavailable || reportCanRetry
              ? "AI evaluation unavailable"
            : "Report needs attention"
          : "No assessment report yet";
    const description =
      isBusy
        ? "Assessment submitted successfully."
        : isRateLimited
          ? "Your answers are saved. Please retry after the cooldown period."
          : isUnavailable
            ? "AI evaluation is temporarily unavailable. Your answers are saved."
            : reportMessage ?? "Complete an assessment to generate a verified backend report and score.";

    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg-primary)] px-6 text-[var(--color-text-primary)]">
        <div className="max-w-xl rounded-[14px] bg-[var(--color-bg-secondary)] p-8 text-center shadow-sm">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
            {isBusy ? <RefreshCw className="h-6 w-6 animate-spin" /> : <Brain className="h-6 w-6" />}
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] md:text-large-title">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--color-text-secondary)]">{description}</p>
          {isBusy && (
            <div className="mt-2 space-y-1 text-sm leading-6 text-[var(--color-text-secondary)]">
              <p>Generating your verified AI evaluation report...</p>
              <p>This may take up to a minute. You can keep this page open.</p>
            </div>
          )}
          {isBusy && (
            <div className="mt-5 grid gap-2 text-left text-sm text-[var(--color-text-secondary)]">
              {["Saving answers", "Evaluating responses", "Calculating score", "Preparing feedback"].map((step, index) => (
                <div key={step} className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 py-2">
                  <CheckCircle2 className={`h-4 w-4 ${index === 0 ? "text-emerald-500" : "text-[var(--color-text-muted)]"}`} />
                  <span>{step}</span>
                </div>
              ))}
            </div>
          )}
          {cooldownRemaining !== null && cooldownRemaining > 0 && (
            <p className="mt-2 text-xs font-semibold text-[var(--color-text-muted)]">
              Retry available in {cooldownRemaining} seconds.
            </p>
          )}
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            {reportCanRetry && (
              <button
                type="button"
                onClick={handleRetryReportGeneration}
                disabled={reportLoadState === "analyzing" || reportLoadState === "loading" || Boolean(cooldownRemaining && cooldownRemaining > 0)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-accent)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw className="h-4 w-4" />
                Retry Report Generation
              </button>
            )}
            {!reportCanRetry && !isBusy && (
              <Link href="/dashboard/student/interview/prep" className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-accent)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--color-accent-hover)]">
                Start Assessment
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
            <Link href="/dashboard/student" className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-3 text-sm font-bold text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]">
              Back to Dashboard
            </Link>
          </div>
          <RagDebugPanel
            title="Report Generation Debug"
            summary="Frontend provider header and report generation request state."
            className="mt-5"
            metadata={reportDebugInfo}
          />
        </div>
      </div>
    );
  }

  const status = resultStatus(data.overallScore);
  const primaryRoleFit = data.roleFit[0];
  const marketplaceEligible = data.overallScore >= PUBLISH_MIN_VERIFIED_SCORE;
  const recommendedNextSteps = backendReport
    ? asStringArray(backendReport.report_json.recommended_improvements).slice(0, 4)
    : data.weaknesses.slice(0, 3);
  const reviewItems = questionReviews(backendReport, data);
  const scoreBreakdown = [
    ...data.performance.filter((item) => item.label !== "AI Integrity"),
    { label: "Code Quality", score: data.skills.find((item) => item.label === "Code Quality")?.pct ?? backendReport?.code_quality_score ?? 0 },
    { label: "Integrity", score: backendReport?.integrity_score ?? data.performance.find((item) => item.label === "AI Integrity")?.score ?? 100 },
  ];
  const strongestSkills = data.skills
    .filter((item) => item.pct >= 65)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 3)
    .map((item) => item.label);

  return (
    <div className="min-h-screen bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:px-6 md:py-10">
        {(reportMessage || backendDisplayData?.embeddingWarning) && (
          <div
            role={reportLoadState === "error" ? "alert" : undefined}
            className={`rounded-2xl border px-5 py-4 text-sm leading-6 ${
              reportLoadState === "error"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200"
                : "border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text-secondary)]"
            }`}
          >
            {reportMessage && <p>{reportMessage}</p>}
            {backendDisplayData?.embeddingWarning && (
              <p className="mt-1 text-amber-700 dark:text-amber-300">
                Discovery readiness note: {backendDisplayData.embeddingWarning}
              </p>
            )}
          </div>
        )}

        <RagDebugPanel
          title="Evaluation RAG Report"
          summary="Provider metadata and rubric retrieval evidence used by backend report generation."
          className="mx-auto"
          metadata={reportDebugMetadata}
        />

        <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
          <div className="grid gap-8 lg:grid-cols-[260px_1fr] lg:items-center">
            <div className="mx-auto flex flex-col items-center text-center">
              <div className="relative">
                <svg width="190" height="190" viewBox="0 0 200 200" aria-label={`Verified score ${data.overallScore} out of 100`}>
                  <circle cx="100" cy="100" r="85" fill="none" stroke="var(--color-border)" strokeWidth="12" />
                  <motion.circle
                    cx="100"
                    cy="100"
                    r="85"
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={`${2 * Math.PI * 85}`}
                    initial={{ strokeDashoffset: 2 * Math.PI * 85 }}
                    animate={{ strokeDashoffset: 2 * Math.PI * 85 * (1 - data.overallScore / 100) }}
                    transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
                    style={{ transform: "rotate(-90deg)", transformOrigin: "center" }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[56px] font-semibold leading-none tracking-[-0.03em] tabular-nums"><AnimatedCounter value={data.overallScore} /></span>
                  <span className="text-[15px] text-[var(--color-text-secondary)] tabular-nums">/ 100</span>
                </div>
              </div>
              <span className={`mt-4 rounded-full border px-3 py-1 text-xs font-bold ${status.tone}`}>
                {status.label}
              </span>
            </div>

            <div className="space-y-6">
              <div>
                <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] md:text-[56px]">
                  You scored {data.overallScore}/100
                </h1>
                <p className="mt-4 max-w-3xl text-[17px] leading-[1.47] text-[var(--color-text-secondary)] md:text-intro">
                  {status.summary} {data.summary}
                </p>
                {providerLine && (
                  <p data-testid="provider-line" className="mt-3 text-[13px] text-[var(--color-text-secondary)]">
                    {providerLine}
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                  <div className="text-[13px] text-[var(--color-text-secondary)]">Role fit</div>
                  <div className="mt-1 text-[17px] font-semibold">{primaryRoleFit?.role ?? candidateProfile?.target_role ?? "Verified candidate"}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-secondary)]">{primaryRoleFit ? `${primaryRoleFit.pct}% match` : "Based on your report"}</div>
                </div>
                <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                  <div className="text-[13px] text-[var(--color-text-secondary)]">Marketplace</div>
                  <div className="mt-1 text-[17px] font-semibold">{marketplaceEligible ? "Eligible" : "Retake recommended"}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-secondary)]">{status.eligibility}</div>
                </div>
                <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                  <div className="text-[13px] text-[var(--color-text-secondary)]">Profile status</div>
                  <div className="mt-1 text-[17px] font-semibold">{effectiveProfilePublished ? "Published" : "Not published"}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-secondary)]">
                    {effectiveProfilePublished ? "Visible to recruiters" : "Ready when you publish"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <RecruiterSwitch
          report={reportLoadState === "ready" || reportLoadState === "fallback" ? { published: effectiveProfilePublished } : null}
          targetRole={candidateProfile?.target_role}
          publish={handlePublishReport}
          publishStalled={autoPublishExpired}
        />

        <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-title">What your score means</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {scoreBreakdown.map((item, index) => (
              <div key={item.label} className="rounded-[14px] bg-[var(--color-bg-secondary)] p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="font-semibold">{item.label === "AI Integrity" ? "Integrity" : item.label}</span>
                  <span className="text-[17px] font-semibold tabular-nums text-[var(--color-text-primary)]"><AnimatedCounter value={item.score} />%</span>
                </div>
                <ScoreBar pct={item.score} color="bg-[var(--color-accent)]" delay={index * 0.05} />
                <p className="mt-3 text-sm leading-6 text-[var(--color-text-secondary)]">
                  {scoreExplanation(item.label, item.score, integrityEventCount(backendReport))}
                </p>
              </div>
            ))}
          </div>
        </section>

        {backendReport && (
          <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
            <div className="mb-2">
              <h2 className="text-title">Integrity flags</h2>
            </div>
            <p className="mb-4 text-sm leading-6 text-[var(--color-text-secondary)]">
              Browser and camera events recorded during the assessment, then signals found in your answers. They are for review, not proof.
            </p>
            <IntegrityFlagList eventsByType={backendReport.report_json.integrity_summary?.events_by_type} />
            {(backendReport.report_json.integrity_evidence?.length ?? 0) > 0 && (
              <div className="mt-4">
                <IntegrityEvidenceList evidence={backendReport.report_json.integrity_evidence} />
              </div>
            )}
          </section>
        )}

        <section className="grid gap-8 lg:grid-cols-[1fr_0.9fr]">
          <div className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
            <div className="mb-6">
              <h2 className="text-title">Verified skills</h2>
            </div>
            <div className="space-y-5">
              {data.skills.map((skill, index) => (
                <div key={skill.label}>
                  <div className="mb-2 flex justify-between gap-4">
                    <span className="text-sm font-semibold">{skill.label}</span>
                    <span className="text-[15px] font-semibold tabular-nums"><AnimatedCounter value={skill.pct} />%</span>
                  </div>
                  <ScoreBar pct={skill.pct} color={skill.color} delay={index * 0.05} />
                </div>
              ))}
            </div>
          </div>

          <div className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
            <div className="mb-6">
              <h2 className="text-title">Best matching roles</h2>
            </div>
            <div className="space-y-4">
              {data.roleFit.map((role, index) => (
                <div key={role.role} className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                  <div className="mb-3 flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
                      <Target className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-semibold">{role.role}</span>
                        <span className="font-mono text-sm font-bold text-[var(--color-accent-ink)]">{role.pct}%</span>
                      </div>
                      <div className="text-xs text-[var(--color-text-muted)]">{role.badge}</div>
                    </div>
                  </div>
                  <ScoreBar pct={role.pct} color={index === 0 ? "bg-[var(--color-accent)]" : "bg-[var(--color-text-secondary)]"} delay={index * 0.08} />
                </div>
              ))}
            </div>
          </div>
        </section>

        {backendReport && (
          <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6">
            <h2 className="mb-1 text-title">Skills verified in this assessment</h2>
            <p className="mb-4 text-sm text-[var(--color-text-secondary)]">
              Tagged automatically from your answers. Each tag links to the questions that showed it, and recruiters see the same list.
            </p>
            <VerifiedSkillChips skills={backendReport.report_json.verified_skills} />
          </section>
        )}

        <section className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/5 p-6">
            <h2 className="mb-4 flex items-center gap-2 text-title">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-300" />
              Your Strengths
            </h2>
            <div className="space-y-3">
              {data.strengths.map((text, index) => (
                <p key={index} className="rounded-2xl border border-emerald-500/15 bg-[var(--color-card)] p-4 text-sm leading-6 text-[var(--color-text-secondary)]">
                  {text}
                </p>
              ))}
            </div>
          </div>
          <div className="rounded-3xl border border-amber-500/20 bg-amber-500/5 p-6">
            <h2 className="mb-4 flex items-center gap-2 text-title">
              <TrendingUp className="h-5 w-5 text-amber-600 dark:text-amber-300" />
              Areas to Improve
            </h2>
            <div className="space-y-3">
              {data.weaknesses.map((text, index) => (
                <p key={index} className="rounded-2xl border border-amber-500/15 bg-[var(--color-card)] p-4 text-sm leading-6 text-[var(--color-text-secondary)]">
                  {text}
                </p>
              ))}
            </div>
          </div>
          <div className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 shadow-sm">
            <h2 className="mb-4 text-title">Recommended Next Steps</h2>
            <div className="space-y-3">
              {recommendedNextSteps.length ? recommendedNextSteps.map((text, index) => (
                <div key={index} className="flex gap-3 rounded-2xl bg-[var(--color-bg-secondary)] p-4 text-sm leading-6 text-[var(--color-text-secondary)]">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] text-xs font-bold text-white">
                    {index + 1}
                  </span>
                  <span>{text}</span>
                </div>
              )) : (
                <p className="text-sm leading-6 text-[var(--color-text-secondary)]">
                  Keep practicing role-specific examples and explain your decisions clearly.
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-title">How you performed question by question</h2>
          </div>
          <div className="space-y-4">
            {reviewItems.map((item, index) => {
              const open = openQ === index;
              return (
                <div key={index} className="overflow-hidden rounded-[14px] bg-[var(--color-bg-secondary)]">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenQ(open ? null : index)}
                    className="flex w-full items-start gap-4 px-5 py-4 text-left"
                  >
                    <span className="mt-0.5 text-[13px] text-[var(--color-text-secondary)] tabular-nums">Q{index + 1}</span>
                    <span className="flex-1">
                      <span className="block text-sm font-semibold leading-6">{item.question}</span>
                      {item.coding && (
                        <span data-testid="coding-split" className="mt-1 block text-[13px] leading-5 text-[var(--color-text-secondary)] tabular-nums">
                          {hiddenTestsLabel(item.coding)}
                          {item.coding.aiPart !== null && <> · AI part {item.coding.aiPart}/100</>}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums">{item.score}/100</span>
                    {open ? <ChevronUp className="mt-0.5 h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden /> : <ChevronDown className="mt-0.5 h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden />}
                  </button>
                  <AnimatePresence>
                    {open && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        className="overflow-hidden border-t border-[var(--color-border)]"
                      >
                        <div className="grid gap-4 p-5 md:grid-cols-2">
                          <div className="rounded-2xl bg-[var(--color-card)] p-4">
                            <div className="text-[13px] text-[var(--color-text-secondary)]">Skill tested</div>
                            <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">{item.skill}</p>
                          </div>
                          <div className="rounded-2xl bg-[var(--color-card)] p-4">
                            <div className="text-[13px] text-[var(--color-text-secondary)]">What went well</div>
                            <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">{item.wentWell}</p>
                          </div>
                          <div className="rounded-2xl bg-[var(--color-card)] p-4">
                            <div className="text-[13px] text-[var(--color-text-secondary)]">What was missing</div>
                            <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">{item.missing}</p>
                          </div>
                          <div className="rounded-2xl bg-[var(--color-card)] p-4">
                            <div className="text-[13px] text-[var(--color-text-secondary)]">How to improve</div>
                            <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">{item.improve}</p>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>

        <section className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
                <Brain className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-title">Main score inputs</h2>
              </div>
            </div>
            <div className="space-y-4">
              {decisionTrace.map((trace, index) => (
                <div key={index} className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="font-semibold">{trace.label}</span>
                    <span className="text-xs font-bold text-[var(--color-accent-ink)]">Weight {trace.weight}</span>
                  </div>
                  <p className="text-sm leading-6 text-[var(--color-text-secondary)]">{trace.reasoning}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 md:p-8">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-title">How recruiters will see this result</h2>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                <div className="text-[13px] text-[var(--color-text-secondary)]">Candidate</div>
                <div className="mt-2 font-bold">{candidateProfile?.full_name ?? "Candidate"}</div>
                <div className="mt-1 text-sm text-[var(--color-text-secondary)]">{candidateProfile?.target_role ?? primaryRoleFit?.role ?? "Verified candidate"}</div>
              </div>
              <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                <div className="text-[13px] text-[var(--color-text-secondary)]">Verified score</div>
                <div className="mt-2 font-mono text-2xl font-bold text-[var(--color-accent-ink)]">{data.overallScore}/100</div>
                <div className="mt-1 text-sm text-[var(--color-text-secondary)]">{data.fit}</div>
              </div>
              <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                <div className="text-[13px] text-[var(--color-text-secondary)]">Strongest skills</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(strongestSkills.length ? strongestSkills : data.strengths.slice(0, 2)).map((skill) => (
                    <span key={skill} className="rounded-full bg-[var(--color-accent-light)] px-3 py-1 text-xs font-bold text-[var(--color-accent-ink)]">
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
              <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
                <div className="text-[13px] text-[var(--color-text-secondary)]">Improvement areas</div>
                <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">
                  {data.weaknesses.slice(0, 2).join(" ")}
                </p>
              </div>
            </div>
            <div className="mt-4 rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] p-4 text-sm leading-6 text-[var(--color-text-secondary)]">
              <strong className="text-[var(--color-text-primary)]">Hiring recommendation:</strong>{" "}
              {marketplaceEligible
                ? "Good candidate to review for junior opportunities that match the role fit above."
                : "Candidate should improve weak areas and retake before broad marketplace promotion."}
            </div>
          </div>
        </section>

        <section className="min-w-0 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6 text-center md:p-10">
          <h2 className="text-[28px] font-semibold tracking-[-0.02em] md:text-[40px]">
            {marketplaceEligible ? "Publish your verified profile" : "Improve and retake the assessment"}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[var(--color-text-secondary)] md:text-base">
            {marketplaceEligible
              ? "Publishing makes your verified result discoverable to recruiters looking for candidates with matching skills."
              : "Review the weak areas, practice targeted examples, and retake when you can show stronger evidence."}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => void handlePublishReport()}
              disabled={
                !marketplaceEligible ||
                publishState === "publishing" ||
                effectiveProfilePublished ||
                reportLoadState === "loading" ||
                reportLoadState === "analyzing" ||
                reportLoadState === "error"
              }
              className="inline-flex h-12 items-center gap-2 rounded-full bg-[var(--color-accent)] px-6 text-[17px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {publishState === "publishing" ? "Publishing..." : effectiveProfilePublished ? "Profile Published" : "Publish Profile"}
            </motion.button>
            <Link href="/dashboard/student/interview/prep" className="inline-flex items-center gap-2.5 rounded-[14px] bg-[var(--color-bg-secondary)] px-6 py-3 text-sm font-bold text-[var(--color-text-primary)] transition-colors hover:border-[var(--color-accent-border)]">
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
              Retake Assessment
            </Link>
            <Link href="/dashboard/student/results/post-mortem" className="inline-flex h-12 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-6 text-[17px] font-medium text-[var(--color-text-primary)] transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97]">
              Review Weak Areas
            </Link>
            <button
              onClick={() => setReportShared(true)}
              className="inline-flex items-center gap-2.5 rounded-[14px] bg-[var(--color-bg-secondary)] px-6 py-3 text-sm font-bold text-[var(--color-text-primary)] transition-colors hover:border-[var(--color-accent-border)]"
            >
              <Share2 className="h-4 w-4" strokeWidth={1.75} />
              {reportShared ? "Share Link Ready" : "Share Report"}
            </button>
          </div>
          {(effectiveProfilePublished || reportShared || publishMessage) && (
            <div className="mt-6 flex flex-col items-center gap-4">
              <p className={`text-sm font-medium ${publishState === "error" ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                {publishMessage ??
                  (effectiveProfilePublished
                    ? embeddingStatus?.has_embedding
                      ? "Your verified profile is visible to recruiters and discovery data is ready."
                      : "Your verified profile is visible to recruiters."
                    : "Share link prepared.")}
              </p>
              {effectiveProfilePublished && (
                <div className="flex flex-wrap justify-center gap-3">
                  <Link href="/dashboard/student/visibility" className="inline-flex h-10 items-center rounded-full bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white hover:bg-[var(--color-accent-hover)]">
                    Manage Profile Visibility
                  </Link>
                  <Link href="/dashboard/student/requests" className="inline-flex h-10 items-center rounded-full bg-[var(--color-bg-secondary)] px-5 text-[15px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]">
                    Review Recruiter Requests
                  </Link>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
