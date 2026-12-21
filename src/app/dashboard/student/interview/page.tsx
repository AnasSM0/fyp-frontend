"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import type {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Timer, Save,
  Play, ChevronUp, ChevronDown,
  Terminal, FileCode2,
  FileText, ArrowLeft, X
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { hasDebugMetadata } from "@/lib/debug-metadata";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ApiError } from "@/lib/api/errors";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import {
  assessmentErrorMessage,
  canUseAssessmentDemoFallback,
  CodeRunnerStatus,
  getCodeRunnerStatus,
  clearStoredActiveAssessmentSessionId,
  getAssessmentSession,
  getLatestAssessmentSession,
  getStoredActiveAssessmentSessionId,
  setStoredActiveAssessmentSessionId,
  setStoredFinishedAssessmentSessionId,
  runAssessmentCode,
  submitAssessmentAnswer,
  submitAssessmentForReport,
} from "@/lib/api/assessment-service";
import {
  AssessmentProgress,
  AssessmentQuestion,
  AssessmentSessionDetail,
  CodeExample,
  CodeLanguage,
  HiddenTestsSummary,
  RunCodeResponse,
  isFinishedSessionStatus,
} from "@/lib/api/types";
import { getBoothUsage } from "@/lib/api/booth-service";
import { appConfig } from "@/lib/config";
import { useIntegrityEvents } from "@/lib/use-integrity-events";
import { useFaceCheck } from "@/lib/face-check/use-face-check";
import { CameraConsent } from "@/components/interview/camera-consent";
import { CameraSelfView } from "@/components/interview/camera-self-view";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Message {
  id: number;
  role: "ai" | "user";
  name: string;
  time: string;
  content: string[];
}

type InterviewMode = "loading" | "backend" | "demo" | "error";

interface InterviewSearchState {
  ready: boolean;
  mode: string | null;
  sessionId: string | null;
}

// ─── Static Data ─────────────────────────────────────────────────────────────

const INITIAL_MESSAGES: Message[] = [
  {
    id: 1,
    role: "ai",
    name: "Interview Assistant",
    time: "10:02 AM",
    content: [
      "Welcome to the technical assessment. Today, we'll be looking at a common algorithmic problem.",
      "**Task:** Given an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.",
      "You may assume that each input would have exactly one solution, and you may not use the same element twice. You can return the answer in any order.",
    ],
  },
  {
    id: 2,
    role: "user",
    name: "Candidate",
    time: "10:05 AM",
    content: [
      "I understand. I'll use a hash map to store the values and their indices as I iterate through the array. This should give us an O(n) time complexity.",
    ],
  },
  {
    id: 3,
    role: "ai",
    name: "Interview Assistant",
    time: "10:06 AM",
    content: [
      "That sounds like an optimal approach. Please go ahead and implement that in the editor.",
    ],
  },
];

// Syntax-highlighted code segments
const CODE_LINES = [
  { indent: 0, tokens: [{ t: "class", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "Solution", c: "#4EC9B0" }, { t: ":", c: "#D4D4D4" }] },
  { indent: 4, tokens: [{ t: "def", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "twoSum", c: "#DCDCAA" }, { t: "(", c: "#D4D4D4" }, { t: "self", c: "#9CDCFE" }, { t: ", ", c: "#D4D4D4" }, { t: "nums", c: "#9CDCFE" }, { t: ": ", c: "#D4D4D4" }, { t: "List", c: "#4EC9B0" }, { t: "[", c: "#D4D4D4" }, { t: "int", c: "#4EC9B0" }, { t: "], ", c: "#D4D4D4" }, { t: "target", c: "#9CDCFE" }, { t: ": ", c: "#D4D4D4" }, { t: "int", c: "#4EC9B0" }, { t: ") -> ", c: "#D4D4D4" }, { t: "List", c: "#4EC9B0" }, { t: "[", c: "#D4D4D4" }, { t: "int", c: "#4EC9B0" }, { t: "]:", c: "#D4D4D4" }] },
  { indent: 8, tokens: [{ t: "# Initialize a hash map to store value: index", c: "#6A9955" }] },
  { indent: 8, tokens: [{ t: "num_map", c: "#9CDCFE" }, { t: " = {}", c: "#D4D4D4" }] },
  { indent: 0, tokens: [{ t: "", c: "#D4D4D4" }] },
  { indent: 8, tokens: [{ t: "for", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "i", c: "#9CDCFE" }, { t: ", ", c: "#D4D4D4" }, { t: "num", c: "#9CDCFE" }, { t: " ", c: "#D4D4D4" }, { t: "in", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "enumerate", c: "#DCDCAA" }, { t: "(", c: "#D4D4D4" }, { t: "nums", c: "#9CDCFE" }, { t: "):", c: "#D4D4D4" }] },
  { indent: 12, tokens: [{ t: "complement", c: "#9CDCFE" }, { t: " = ", c: "#D4D4D4" }, { t: "target", c: "#9CDCFE" }, { t: " - ", c: "#D4D4D4" }, { t: "num", c: "#9CDCFE" }] },
  { indent: 12, tokens: [{ t: "if", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "complement", c: "#9CDCFE" }, { t: " ", c: "#D4D4D4" }, { t: "in", c: "#C586C0" }, { t: " ", c: "#D4D4D4" }, { t: "num_map", c: "#9CDCFE" }, { t: ":", c: "#D4D4D4" }] },
  { indent: 16, tokens: [{ t: "return", c: "#C586C0" }, { t: " [", c: "#D4D4D4" }, { t: "num_map", c: "#9CDCFE" }, { t: "[", c: "#D4D4D4" }, { t: "complement", c: "#9CDCFE" }, { t: "], ", c: "#D4D4D4" }, { t: "i", c: "#9CDCFE" }, { t: "]", c: "#D4D4D4" }] },
  { indent: 12, tokens: [{ t: "num_map", c: "#9CDCFE" }, { t: "[", c: "#D4D4D4" }, { t: "num", c: "#9CDCFE" }, { t: "] = ", c: "#D4D4D4" }, { t: "i", c: "#9CDCFE" }] },
];

function codeLinesToText(): string {
  return CODE_LINES.map((line) => {
    const content = line.tokens.map((token) => token.t).join("");
    return `${" ".repeat(line.indent)}${content}`;
  }).join("\n");
}

type QuestionUxMode = "text" | "coding" | "debugging_text" | "debugging_code";

interface QuestionPresentation {
  mode: QuestionUxMode;
  requiresCode: boolean;
  hasCodeSnippet: boolean;
  codeSnippet: string | null;
  label: string;
  expectedAnswerStyle: string;
}

interface AnswerGuidance {
  title: string;
  items: string[];
  outline: string;
  placeholder: string;
  expectation: string;
}

const DEMO_QUESTION: AssessmentQuestion = {
  id: "demo-coding-question",
  question_bank_id: "demo",
  order_index: 0,
  question_text:
    "Given an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.",
  question_type: "coding",
  category: "algorithm",
  difficulty: "intermediate",
  time_limit_seconds: 45 * 60,
  expected_concepts: ["hash map lookup", "single pass traversal", "time complexity", "edge cases"],
  scoring_rubric: { requires_code: true },
};

// ─── Code runner ─────────────────────────────────────────────────────────────

const LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  python: "Python",
  javascript: "JavaScript",
  typescript: "TypeScript",
  java: "Java",
  cpp: "C++",
  sql: "SQL",
};

const LANGUAGE_FILES: Record<CodeLanguage, string> = {
  python: "solution.py",
  javascript: "solution.js",
  typescript: "solution.ts",
  java: "Solution.java",
  cpp: "solution.cpp",
  sql: "query.sql",
};

const AI_GRADED_NOTE = "Graded by the AI against the rubric";
// Booth mode only: shown once the day's AI budget is spent and the offline stub grades.
const AI_BUDGET_NOTE = "Graded by the offline stub today: AI budget reached";
// AI-graded code (React components, pseudocode) is never run, so its tab names no language.
const AI_GRADED_FILE = "answer.txt";
const CODE_RUNNER_OFFLINE = "Code runner offline";
const EDITOR_INDENT = "  ";
// The API's limits on code length (RunCodeRequest.code and SubmitAnswerRequest.code_text).
const RUN_CODE_MAX_CHARS = 12_000;
const SUBMIT_CODE_MAX_CHARS = 20_000;
// While the runner is offline, /health is asked again this often until it is back.
const RUNNER_OFFLINE_RECHECK_MS = 30_000;
// How long an integrity notice ("This has been recorded.") stays on screen.
const INTEGRITY_NOTICE_MS = 4000;
const PASTE_BLOCKED_NOTICE = "Pasting is disabled during the assessment.";
const COPY_BLOCKED_NOTICE = "Copying the question is disabled during the assessment.";

type AnswerField = "written_answer" | "approach_note" | "code_answer";
// Dropping text onto an answer field must not insert it.
const preventDragOver = (event: ReactDragEvent) => event.preventDefault();

/** The offline recheck interval. e2e tests may shorten it via window.__hirdupRunnerRecheckMs. */
function runnerRecheckMs(): number {
  const override = (window as Window & { __hirdupRunnerRecheckMs?: unknown }).__hirdupRunnerRecheckMs;
  return typeof override === "number" && override > 0 ? override : RUNNER_OFFLINE_RECHECK_MS;
}

function isCodeLanguage(value: unknown): value is CodeLanguage {
  return typeof value === "string" && value in LANGUAGE_LABELS;
}

/** The languages the candidate can run this question in; empty when the AI grades it. */
function runnableLanguages(question: AssessmentQuestion | null): CodeLanguage[] {
  if (!question?.execution_supported) return [];
  return (question.languages ?? []).filter(isCodeLanguage);
}

function starterFor(question: AssessmentQuestion, language: CodeLanguage): string {
  return (
    question.starter_by_language?.[language] ??
    (question.language === language ? question.starter_code : null) ??
    ""
  );
}

function commentPrefix(language: CodeLanguage | null): string {
  if (language === "python") return "#";
  if (language === "sql") return "--";
  return "//";
}

function draftKey(sessionId: string, questionId: string, language: CodeLanguage): string {
  return `hirdup:draft:${sessionId}:${questionId}:${language}`;
}

function draftLanguageKey(sessionId: string, questionId: string): string {
  return `hirdup:draft-language:${sessionId}:${questionId}`;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage full or blocked: the draft still lives in component state.
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}

function hiddenTestsFromMetadata(metadata: unknown): HiddenTestsSummary | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>).hidden_tests;
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.status !== "string" || typeof record.passed !== "number" || typeof record.total !== "number") {
    return null;
  }
  return {
    status: record.status as HiddenTestsSummary["status"],
    passed: record.passed,
    total: record.total,
    language: typeof record.language === "string" ? record.language : "",
    runtime_ms: typeof record.runtime_ms === "number" ? record.runtime_ms : 0,
    tests: Array.isArray(record.tests) ? (record.tests as HiddenTestsSummary["tests"]) : [],
  };
}

function hiddenTestsText(summary: HiddenTestsSummary): string {
  return summary.status === "not_run"
    ? "Tests could not be run"
    : `Hidden tests: ${summary.passed} of ${summary.total} passed`;
}

function hiddenTestsDetail(summary: HiddenTestsSummary): string {
  if (summary.status === "not_run") return "They run again when your report is generated.";
  if (summary.status === "compile_error") return "Your code did not compile.";
  const label = isCodeLanguage(summary.language) ? LANGUAGE_LABELS[summary.language] : summary.language;
  return [label, summary.runtime_ms ? `${summary.runtime_ms} ms` : null].filter(Boolean).join(" · ");
}

function formatExampleValue(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function normalizeSignal(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[_-]+/g, " ");
}

function metadataRequiresCode(question: AssessmentQuestion): boolean {
  const sources = [
    question.scoring_rubric,
    (question as AssessmentQuestion & { metadata?: Record<string, unknown> }).metadata,
    (question as AssessmentQuestion & { metadata_json?: Record<string, unknown> }).metadata_json,
  ].filter(Boolean) as Record<string, unknown>[];

  return sources.some((source) =>
    ["requires_code", "code_required", "requiresImplementation", "requires_implementation"].some(
      (key) => source[key] === true
    )
  );
}

function extractCodeSnippet(text: string): string | null {
  const fenced = text.match(/```(?:[a-zA-Z0-9_-]+)?\s*([\s\S]*?)```/);
  if (fenced?.[1]?.trim()) return fenced[1].trim();

  const lines = text.split("\n");
  const snippetLines = lines.filter((line) =>
    /^\s*(class |def |function |const |let |var |SELECT |INSERT |UPDATE |DELETE |Traceback|Error:|Exception|HTTP\/|GET |POST |PUT |PATCH )/i.test(line)
  );
  return snippetLines.length >= 2 ? snippetLines.join("\n").trim() : null;
}

function buildQuestionPresentation(question: AssessmentQuestion | null): QuestionPresentation {
  if (!question) {
    return {
      mode: "text",
      requiresCode: false,
      hasCodeSnippet: false,
      codeSnippet: null,
      label: "Answer",
      expectedAnswerStyle: "Answer the current prompt clearly, then finish when all questions are complete.",
    };
  }

  const questionType = normalizeSignal(question.question_type);
  const category = normalizeSignal(question.category);
  const text = normalizeSignal(question.question_text);
  const signal = `${questionType} ${category} ${text}`;
  const codeSnippet = extractCodeSnippet(question.question_text);
  const isDebugging = questionType.includes("debug") || category.includes("debug");
  const explicitCode = questionType === "coding" || questionType.includes("coding");
  const implementationCategory =
    category.includes("implementation") ||
    category.includes("coding") ||
    category.includes("algorithm") ||
    category.includes("component design") ||
    category.includes("code quality");
  const asksForCode =
    /\b(write|implement|build|code|fix|patch|refactor|complete)\b/.test(signal) &&
    /\b(function|component|endpoint|query|class|method|sql|api|code|implementation)\b/.test(signal);
  const requiresCode =
    Boolean(question.execution_supported) ||
    metadataRequiresCode(question) ||
    explicitCode ||
    implementationCategory ||
    (isDebugging && asksForCode);
  const hasCodeSnippet = Boolean(codeSnippet);

  let mode: QuestionUxMode = "text";
  if (isDebugging) {
    mode = requiresCode ? "debugging_code" : "debugging_text";
  } else if (requiresCode) {
    mode = "coding";
  }

  const label =
    question.kind === "follow_up"
      ? "Follow-up Question"
      : question.objective_question || questionType.includes("mcq")
      ? "Objective Check"
      : mode === "coding"
      ? "Coding Task"
      : mode === "debugging_code"
        ? "Debug & Patch"
        : mode === "debugging_text"
          ? "Debugging Scenario"
          : questionType.includes("system")
            ? "System Design"
            : questionType.includes("communication")
              ? "Communication"
              : category.includes("database")
                ? "Database Design"
                : "Interview Question";

  const expectedAnswerStyle =
    mode === "coding"
      ? "Submit working code and add a concise note about your approach, complexity, and edge cases."
      : mode === "debugging_code"
        ? "Identify the likely root cause, explain the fix, then provide the code or patch."
        : mode === "debugging_text"
          ? "Explain symptoms, root cause, verification steps, and the safest fix path."
          : questionType.includes("system") || category.includes("architecture")
            ? "Cover architecture, data flow, tradeoffs, failure cases, and how you would validate the design."
            : questionType.includes("communication")
              ? "Use a structured, evidence-based answer with context, decision, tradeoff, and outcome."
              : category.includes("database")
                ? "Explain schema/query choices, constraints, indexing, consistency, and tradeoffs."
                : "Explain your reasoning clearly, include assumptions, tradeoffs, and concrete examples.";

  return { mode, requiresCode, hasCodeSnippet, codeSnippet, label, expectedAnswerStyle };
}

function buildAnswerGuidance(question: AssessmentQuestion | null, presentation: QuestionPresentation): AnswerGuidance {
  const questionType = normalizeSignal(question?.question_type);
  const category = normalizeSignal(question?.category);
  const signal = `${questionType} ${category}`;

  if (presentation.mode === "debugging_text" || signal.includes("debug")) {
    return {
      title: "Structure your debugging answer",
      items: ["Reproduction steps", "Logs or metrics to inspect", "Likely causes", "Fix", "Prevention"],
      outline: "Reproduction:\nSignals/logs to check:\nLikely cause:\nFix:\nPrevention:",
      placeholder: "Write a structured debugging answer. Include reproduction steps, signals, likely cause, fix, and prevention.",
      expectation: "Recommended: 5-8 sentences or structured bullets.",
    };
  }

  if (questionType.includes("system") || category.includes("system") || category.includes("architecture")) {
    return {
      title: "Structure your system design answer",
      items: ["Requirements", "Architecture", "Data flow", "Scaling/failure handling", "Tradeoffs"],
      outline: "Requirements:\nArchitecture:\nData flow:\nScaling/failure handling:\nTradeoffs:\nFinal recommendation:",
      placeholder: "Write a structured system design answer. Include requirements, architecture, data flow, scaling, and tradeoffs.",
      expectation: "Recommended: concise sections or 6-10 focused bullets.",
    };
  }

  if (questionType.includes("communication") || category.includes("communication")) {
    return {
      title: "Structure your communication answer",
      items: ["Clear explanation", "Reasoning", "Tradeoffs", "Concrete example", "Final recommendation"],
      outline: "Context:\nReasoning:\nTradeoffs:\nExample:\nFinal recommendation:",
      placeholder: "Write a clear answer. Include your reasoning, tradeoffs, an example, and a final recommendation.",
      expectation: "Recommended: 5-8 sentences with a clear final recommendation.",
    };
  }

  return {
    title: "Structure your interview answer",
    items: ["Assumptions", "Step-by-step approach", "Tradeoffs", "Edge cases", "Concrete example"],
    outline: "Assumptions:\nApproach:\nTradeoffs:\nEdge cases:\nExample:\nFinal answer:",
    placeholder: "Write a structured answer. Include assumptions, reasoning, tradeoffs, and examples.",
    expectation: "Recommended: 5-8 sentences or structured bullets.",
  };
}

function shouldSubmitCodeText(question: AssessmentQuestion | null): boolean {
  return buildQuestionPresentation(question).requiresCode;
}

function isObjectiveQuestion(question: AssessmentQuestion | null): boolean {
  return Boolean(question?.objective_question && question.objective_options?.length);
}

function optionText(question: AssessmentQuestion | null, optionId: string | null): string | null {
  if (!question || !optionId) return null;
  return question.objective_options?.find((option) => option.id === optionId)?.text ?? null;
}

function initialCodeForQuestion(question: AssessmentQuestion | null): string {
  if (!question) return codeLinesToText();
  if (question.starter_code?.trim()) return question.starter_code;
  const snippet = extractCodeSnippet(question.question_text);
  if (snippet) return snippet;
  if (question.id === DEMO_QUESTION.id) return codeLinesToText();
  return "";
}

function questionToMessage(question: AssessmentQuestion): Message {
  const isFollowUp = question.kind === "follow_up";
  return {
    id: Date.now() + question.order_index,
    role: "ai",
    name: isFollowUp ? "Interview Assistant · Follow-up" : "Interview Assistant",
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    content: isFollowUp
      ? [question.question_text, "Follow-up on your previous answer, so the interviewer can see how deep your understanding goes."]
      : [
          question.question_text,
          `Focus area: ${question.category.replaceAll("_", " ")}. Difficulty: ${question.difficulty}.`,
        ],
  };
}

function messagesFromSessionDetail(detail: AssessmentSessionDetail): Message[] {
  const answerByQuestion = new Map(
    detail.answers.map((answer) => [answer.assessment_question_id, answer])
  );
  const nextMessages: Message[] = [];

  [...detail.questions]
    .sort((a, b) => a.order_index - b.order_index)
    .some((question) => {
      nextMessages.push(questionToMessage(question));
      const answer = answerByQuestion.get(question.id);
      if (!answer) return true;
      nextMessages.push({
        id: Date.now() + question.order_index + 100,
        role: "user",
        name: "Candidate",
        time: "Submitted",
        content: [answer.answer_text || "Code response submitted."],
      });
      return false;
    });

  if (detail.current_question === null && detail.answers.length > 0) {
    nextMessages.push({
      id: Date.now() + 999,
      role: "ai",
      name: "Interview Assistant",
      time: "Now",
      content: ["All planned questions are answered. Finish the assessment to unlock your results page."],
    });
  }

  return nextMessages.length > 0 ? nextMessages : INITIAL_MESSAGES;
}

function formatDisplayValue(value: string | null | undefined): string {
  return (value || "general").replaceAll("_", " ").replaceAll("-", " ");
}

type ConsoleLine = { type: "success" | "info" | "error"; text: string };

function runResultLines(
  result: RunCodeResponse | null,
  {
    runnable,
    isRunning,
    runnerOffline,
    exampleCount,
    gradedNote,
  }: { runnable: boolean; isRunning: boolean; runnerOffline: boolean; exampleCount: number; gradedNote: string }
): ConsoleLine[] {
  if (!runnable) {
    return [{ type: "info", text: `${gradedNote}. No code is run for this question.` }];
  }
  if (isRunning) {
    return [{ type: "info", text: "Running your code against the examples..." }];
  }
  if (runnerOffline && (!result || result.status === "offline")) {
    return [{ type: "error", text: `${CODE_RUNNER_OFFLINE}. Your answer can still be submitted; its tests run when the report is generated.` }];
  }
  if (!result) {
    const examples = exampleCount === 1 ? "the example" : exampleCount ? `the ${exampleCount} examples` : "the examples";
    return [{
      type: "info",
      text: `Run Code runs your code against ${examples} shown with the question. Submit Answer also runs the hidden tests.`,
    }];
  }

  const lines: ConsoleLine[] = [];
  // Not run at all: one message, no per-test noise.
  if (result.status === "busy") {
    return [{ type: "info", text: result.message || "The code runner is busy. Try again in a moment." }];
  }
  if (result.status === "offline") {
    return [{ type: "error", text: `${CODE_RUNNER_OFFLINE}. Your answer can still be submitted; its tests run when the report is generated.` }];
  }
  if (result.status === "compile_error") {
    lines.push({ type: "error", text: result.message || "Your code could not be compiled." });
    if (result.stderr.trim()) lines.push({ type: "error", text: result.stderr.trim() });
    return lines;
  }
  if (result.status === "error" && !result.runtime_ms && result.test_results.every((test) => !test.passed)) {
    const ranNothing = result.test_results.length === 0 || result.test_results.every((test) => test.error === result.message);
    if (ranNothing) return [{ type: "error", text: result.message }];
  }

  lines.push({
    type: result.status === "passed" ? "success" : "error",
    text: `${result.message}${result.runtime_ms ? ` · ${result.runtime_ms} ms` : ""}`,
  });

  for (const test of result.test_results) {
    lines.push({
      type: test.passed ? "success" : "error",
      text: `${test.passed ? "PASS" : "FAIL"} ${test.name}`,
    });
    if (!test.passed) {
      if (test.expected_output != null) lines.push({ type: "info", text: `  Expected: ${test.expected_output}` });
      if (test.actual_output != null) lines.push({ type: "info", text: `  Actual: ${test.actual_output}` });
      if (test.error) lines.push({ type: "error", text: `  ${test.error}` });
    }
  }

  if (result.stdout.trim()) {
    lines.push({ type: "info", text: "stdout:" });
    lines.push({ type: "info", text: result.stdout.replace(/\n$/, "") });
  }
  if (result.stderr.trim() && (result.status === "error" || result.status === "timeout")) {
    lines.push({ type: "error", text: result.stderr.trim() });
  }
  return lines;
}

/** "1, \"a\"" for an args list, the JSON for a keyword-args object. */
function formatArgs(args: unknown): string {
  if (Array.isArray(args)) return args.map(formatExampleValue).join(", ");
  return args === undefined ? "" : formatExampleValue(args);
}

type ExampleStep = { call?: string; args?: unknown; expected?: unknown; unordered?: boolean; advance?: number };

/** One readable line per class-test step: the call, its arguments and what it returns. */
function stepLine(step: ExampleStep): string {
  if (typeof step.advance === "number") return `advance the clock ${step.advance} s`;
  const call = step.call === "constructor" ? "new" : `.${step.call ?? "?"}`;
  const result = "expected" in step ? ` → ${formatExampleValue(step.expected)}${step.unordered ? " (any order)" : ""}` : "";
  return `${call}(${formatArgs(step.args)})${result}`;
}

function exampleOutcome(example: CodeExample): string | null {
  if (example.raises === true) return "Expected: raises an error";
  if (typeof example.check === "string") return `Expected: any correct answer (checked by ${example.check.replaceAll("_", " ")})`;
  if ("expected" in example) {
    return `Expected: ${formatExampleValue(example.expected)}${example.unordered ? " (any order)" : ""}`;
  }
  return null;
}

function ExamplesCard({ examples }: { examples: CodeExample[] }) {
  if (examples.length === 0) return null;
  const exampleText = "whitespace-pre-wrap break-all font-mono text-[12px] leading-[1.5] text-[var(--color-text-secondary)]";
  return (
    <div className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] p-3">
      <p className="text-[13px] text-[var(--color-text-secondary)]">Examples (Run Code checks these)</p>
      <ul className="mt-2 space-y-2">
        {examples.map((example, index) => {
          const steps = Array.isArray(example.steps) ? (example.steps as ExampleStep[]) : null;
          const outcome = steps ? null : exampleOutcome(example);
          return (
            <li key={`${example.name ?? index}`} className="rounded-[8px] bg-[var(--color-bg-secondary)] px-3 py-2">
              <p className="text-[13px] font-medium text-[var(--color-text-primary)]">{example.name ?? `Example ${index + 1}`}</p>
              {steps && (
                <ol className="mt-1 space-y-0.5" aria-label="Steps">
                  {steps.map((step, stepIndex) => (
                    <li key={stepIndex} className={exampleText}>
                      {stepLine(step)}
                    </li>
                  ))}
                </ol>
              )}
              {!steps && "args" in example && (
                <p className={`mt-1 ${exampleText}`}>Input: {formatArgs(example.args)}</p>
              )}
              {typeof example.seed_sql === "string" && (
                <pre className={`mt-1 max-h-32 overflow-y-auto ${exampleText}`}>Data: {example.seed_sql}</pre>
              )}
              {outcome && <p className={exampleText}>{outcome}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function CountdownTimer({ initial }: { initial: number }) {
  const [seconds, setSeconds] = useState(initial);

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, []);

  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  const isLow = seconds < 300;

  return (
    <div
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 font-mono text-[15px] font-medium tabular-nums transition-colors ${
        isLow ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
      }`}
      aria-label={`Time left ${mins} minutes ${secs} seconds`}
    >
      <Timer className="h-4 w-4 text-[var(--color-text-secondary)]" strokeWidth={1.75} />
      {mins}:{secs}
    </div>
  );
}

function QuestionDetailCard({
  question,
  presentation,
  compact = false,
}: {
  question: AssessmentQuestion | null;
  presentation: QuestionPresentation;
  compact?: boolean;
}) {
  if (!question) {
    return (
      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <p className="text-[13px] font-bold text-[var(--color-text-primary)]">No active question</p>
        <p className="mt-2 text-[13px] text-[var(--color-text-secondary)]">
          Finish the assessment when the backend marks all questions answered.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-primary)]">
          {presentation.label}
        </span>
        <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] capitalize text-[var(--color-text-secondary)]">
          {formatDisplayValue(question.difficulty)}
        </span>
        <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] capitalize text-[var(--color-text-secondary)]">
          {formatDisplayValue(question.category)}
        </span>
      </div>

      <p className={`${compact ? "text-[15px]" : "text-[18px]"} font-semibold leading-[1.55] text-[var(--color-text-primary)]`}>
        {question.question_text}
      </p>

      {!compact && (
        <div className="mt-4 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3">
          <p className="text-[13px] text-[var(--color-text-secondary)]">
            Expected answer style
          </p>
          <p className="mt-1 text-[13px] leading-[1.55] text-[var(--color-text-secondary)]">
            {presentation.expectedAnswerStyle}
          </p>
        </div>
      )}

      {question.expected_concepts.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {question.expected_concepts.slice(0, compact ? 5 : 8).map((concept) => (
            <span
              key={concept}
              className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-text-secondary)]"
            >
              {concept}
            </span>
          ))}
        </div>
      )}

      {presentation.codeSnippet && !presentation.requiresCode && (
        <pre className="mt-4 max-h-40 overflow-auto rounded-[10px] border border-[var(--color-border)] bg-[var(--color-bg-dark)] p-4 text-[12px] leading-[1.55] text-slate-100">
          {presentation.codeSnippet}
        </pre>
      )}
    </div>
  );
}

function SimpleQuestionCard({
  question,
  presentation,
  current,
  total,
}: {
  question: AssessmentQuestion | null;
  presentation: QuestionPresentation;
  current: number;
  total: number;
}) {
  if (!question) {
    return (
      <div className="shrink-0 rounded-[14px] bg-[var(--color-card)] p-5">
        <p className="text-[15px] font-bold text-[var(--color-text-primary)]">No active question</p>
        <p className="mt-2 text-[13px] text-[var(--color-text-secondary)]">
          Finish the assessment when all backend questions are answered.
        </p>
      </div>
    );
  }

  return (
    <section className="shrink-0 rounded-[14px] bg-[var(--color-card)] p-5">
      <p className="text-[14px] text-[var(--color-text-secondary)] tabular-nums">
        Question {current || 0} of {total || 0}
      </p>
      <h1 className="mt-2 text-[24px] font-semibold leading-[1.3] tracking-[-0.02em] text-[var(--color-text-primary)] md:text-[28px]">
        {question.question_text}
      </h1>
      <div className="mt-3 text-[14px] capitalize text-[var(--color-text-secondary)]">
        {presentation.label} · {formatDisplayValue(question.difficulty)} · {formatDisplayValue(question.category)}
      </div>
    </section>
  );
}

function ObjectiveOptions({
  question,
  selectedOptionId,
  onSelect,
}: {
  question: AssessmentQuestion | null;
  selectedOptionId: string | null;
  onSelect: (optionId: string) => void;
}) {
  const options = question?.objective_options ?? [];
  if (!question || options.length === 0) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
      <div className="mb-3">
        <p id="objective-options-label" className="text-[15px] font-semibold text-[var(--color-text-primary)]">Choose one answer</p>
        <p className="text-[12px] text-[var(--color-text-muted)]">
          This objective check is scored by the backend. The answer key is hidden until evaluation is complete.
        </p>
      </div>
      <div
        className="grid gap-2 overflow-y-auto"
        role="radiogroup"
        aria-labelledby="objective-options-label"
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key)) return;
          event.preventDefault();
          const current = options.findIndex((option) => option.id === selectedOptionId);
          const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
          const next = options[(current + step + options.length) % options.length];
          onSelect(next.id);
          (event.currentTarget.querySelector(`[data-option-id="${next.id}"]`) as HTMLElement | null)?.focus();
        }}
      >
        {options.map((option, index) => {
          const selected = selectedOptionId === option.id;
          const focusable = selected || (!selectedOptionId && index === 0);
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={focusable ? 0 : -1}
              data-option-id={option.id}
              onClick={() => onSelect(option.id)}
              className={`flex items-start gap-3 rounded-[10px] border p-3 text-left transition ${
                selected
                  ? "border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-text-primary)]"
                  : "border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text-secondary)] hover:border-[var(--color-accent)]/50 hover:bg-[var(--color-bg-subtle)]"
              }`}
            >
              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold ${
                selected
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                  : "border-[var(--color-border)] text-[var(--color-text-muted)]"
              }`}>
                {String.fromCharCode(65 + index)}
              </span>
              <span className="text-[14px] font-semibold leading-6">{option.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AnswerGuideDisclosure({
  guidance,
  onUseTemplate,
}: {
  guidance: AnswerGuidance;
  onUseTemplate: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="shrink-0 rounded-[10px] bg-[var(--color-bg-secondary)] px-3 py-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">Answer guide</span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-[var(--color-text-muted)]" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[var(--color-text-muted)]" />
        )}
      </button>
      {open && (
        <div className="mt-2 border-t border-[var(--color-border)] pt-2">
          <ul className="grid gap-1 text-[13px] leading-6 text-[var(--color-text-secondary)] sm:grid-cols-2">
            {guidance.items.map((item) => (
              <li key={item}>- {item}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onUseTemplate}
            className="mt-3 inline-flex items-center gap-2 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-[12px] font-bold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <FileText className="h-4 w-4" strokeWidth={1.5} />
            Use answer structure
          </button>
        </div>
      )}
    </div>
  );
}

function InterviewDebugLauncher({ metadata }: { metadata: unknown }) {
  const [canShow, setCanShow] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setCanShow(window.localStorage.getItem("xlr8_show_debug_metadata") === "true");
    } catch {
      setCanShow(false);
    }
  }, []);

  if (!canShow || !hasDebugMetadata(metadata)) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-[70] rounded-full border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-[12px] font-bold text-[var(--color-text-secondary)] shadow-lg transition hover:bg-[var(--color-bg-secondary)] hover:text-[var(--color-text-primary)]"
      >
        Debug
      </button>

      {open && (
        <div className="fixed inset-0 z-[90] bg-black/35 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="ml-auto flex h-full w-full max-w-xl flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
              <div>
                <p className="text-sm font-bold text-[var(--color-text-primary)]">Debug metadata</p>
                <p className="text-xs text-[var(--color-text-muted)]">Collapsed by default. Visible only in debug mode.</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-secondary)] hover:text-[var(--color-text-primary)]"
                aria-label="Close debug metadata"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <RagDebugPanel
                title="Interview RAG Session"
                summary="Backend question source, selected RAG documents, and current question metadata."
                metadata={metadata}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SubmitAnswerButton({
  isSubmitting,
  disabled,
  isCodeFocused,
  label,
  onClick,
}: {
  isSubmitting: boolean;
  disabled: boolean;
  isCodeFocused: boolean;
  label?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 items-center justify-center gap-2 rounded-full bg-[var(--color-accent)] px-4 text-[14px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {isSubmitting ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden />
      ) : null}
      {label ?? (isCodeFocused ? "Submit Code Answer" : "Submit Answer")}
    </button>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function AIInterviewPage() {
  const [, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [inputValue, setInputValue] = useState("");
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [codeText, setCodeText] = useState(codeLinesToText());
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runResult, setRunResult] = useState<RunCodeResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAnswerSubmitting, setIsAnswerSubmitting] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [draftSaved, setDraftSaved] = useState(false);
  const [interviewMode, setInterviewMode] = useState<InterviewMode>("loading");
  const [backendSessionId, setBackendSessionId] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<AssessmentQuestion | null>(null);
  const [progress, setProgress] = useState<AssessmentProgress | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [backendNotice, setBackendNotice] = useState<string | null>(null);
  const [sessionMetadata, setSessionMetadata] = useState<Record<string, unknown> | null>(null);
  // Runnable questions: the picked language and a draft per language (also in localStorage).
  const [language, setLanguage] = useState<CodeLanguage | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<CodeLanguage, string>>>({});
  const [runnerStatus, setRunnerStatus] = useState<CodeRunnerStatus>("unknown");
  const [hiddenTests, setHiddenTests] = useState<HiddenTestsSummary | null>(null);
  const [gradedNote, setGradedNote] = useState(AI_GRADED_NOTE);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  // Escape releases the editor: the next Tab moves focus on instead of indenting.
  const tabReleased = useRef(false);
  const currentQuestionIdRef = useRef<string | null>(null);
  const [questionStartedAt, setQuestionStartedAt] = useState(() => Date.now());
  const [requestSearch, setRequestSearch] = useState<InterviewSearchState>({
    ready: false,
    mode: null,
    sessionId: null,
  });
  const router = useRouter();
  const { completeAssessment } = useMarketplaceStore();
  const { flushIntegrityEvents, recordIntegrityEvent } = useIntegrityEvents(
    backendSessionId,
    interviewMode === "backend"
  );
  // A short non-blocking notice for integrity flags (camera now, blocked paste and copy next).
  const [integrityNotice, setIntegrityNotice] = useState<string | null>(null);
  const integrityNoticeTimer = useRef<number | null>(null);
  const showIntegrityNotice = useCallback((message: string) => {
    setIntegrityNotice(message);
    if (integrityNoticeTimer.current !== null) window.clearTimeout(integrityNoticeTimer.current);
    integrityNoticeTimer.current = window.setTimeout(() => {
      integrityNoticeTimer.current = null;
      setIntegrityNotice(null);
    }, INTEGRITY_NOTICE_MS);
  }, []);
  useEffect(
    () => () => {
      if (integrityNoticeTimer.current !== null) window.clearTimeout(integrityNoticeTimer.current);
    },
    []
  );
  // Pasting and dropping into an answer is blocked and recorded (a number and a label, never the text).
  const blockPaste = useCallback(
    (field: AnswerField) => (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
      event.preventDefault();
      recordIntegrityEvent("PASTE_ATTEMPT", {
        pasted_chars: event.clipboardData?.getData("text")?.length ?? 0,
        blocked: true,
        field,
      });
      showIntegrityNotice(PASTE_BLOCKED_NOTICE);
    },
    [recordIntegrityEvent, showIntegrityNotice]
  );
  const blockDrop = useCallback(
    (field: AnswerField) => (event: ReactDragEvent<HTMLTextAreaElement>) => {
      event.preventDefault();
      recordIntegrityEvent("PASTE_ATTEMPT", {
        pasted_chars: event.dataTransfer?.getData("text")?.length ?? 0,
        blocked: true,
        source: "drop",
        field,
      });
      showIntegrityNotice(PASTE_BLOCKED_NOTICE);
    },
    [recordIntegrityEvent, showIntegrityNotice]
  );
  // Copying or cutting anything on the page is blocked (a select-all copy starts outside the question);
  // the answer fields and the runner output, marked data-integrity-allow-copy, stay copyable.
  const blockQuestionCopy = useCallback(
    (event: ReactClipboardEvent<HTMLElement>) => {
      if ((event.target as Element | null)?.closest?.("[data-integrity-allow-copy]")) return;
      event.preventDefault();
      recordIntegrityEvent("COPY_ATTEMPT", { blocked: true });
      showIntegrityNotice(COPY_BLOCKED_NOTICE);
    },
    [recordIntegrityEvent, showIntegrityNotice]
  );
  const faceCheck = useFaceCheck({
    enabled: interviewMode === "backend",
    record: recordIntegrityEvent,
    flush: flushIntegrityEvents,
    onNotice: showIntegrityNotice,
  });
  // The camera choice is made once per page load; until then answers cannot be submitted.
  const [cameraChoiceMade, setCameraChoiceMade] = useState(false);
  const cameraChoiceMadeRef = useRef(false);
  const cameraConsentOpen = interviewMode === "backend" && !cameraChoiceMade;
  // The first settled choice closes the dialog and restarts the question timer, so time on
  // the dialog does not count toward the answer time. A start that settles after the
  // candidate already declined changes nothing.
  const settleCameraChoice = () => {
    if (cameraChoiceMadeRef.current) return;
    cameraChoiceMadeRef.current = true;
    setCameraChoiceMade(true);
    setQuestionStartedAt(Date.now());
  };
  const handleCameraTurnOn = async () => {
    await faceCheck.turnOn();
    settleCameraChoice();
  };
  const handleCameraDecline = () => {
    faceCheck.decline();
    settleCameraChoice();
  };
  const displayQuestion =
    currentQuestion ?? (interviewMode === "demo" ? DEMO_QUESTION : null);
  const questionPresentation = buildQuestionPresentation(displayQuestion);
  const answerGuidance = buildAnswerGuidance(displayQuestion, questionPresentation);
  const isObjective = isObjectiveQuestion(displayQuestion);
  const isCodeFocused =
    questionPresentation.mode === "coding" || questionPresentation.mode === "debugging_code";
  const languages = runnableLanguages(displayQuestion);
  const isRunnable = languages.length > 0;
  const activeLanguage: CodeLanguage | null = isRunnable
    ? language && languages.includes(language)
      ? language
      : languages[0]
    : null;
  const editorFileName = activeLanguage ? LANGUAGE_FILES[activeLanguage] : AI_GRADED_FILE;
  const runnerOffline = runnerStatus === "offline";
  const currentQuestionRunnable = runnableLanguages(currentQuestion).length > 0;
  const answeredCount = progress?.answered ?? 0;
  const totalQuestions = progress?.total ?? (displayQuestion ? 1 : 0);
  const currentQuestionNumber = displayQuestion
    ? Math.min(answeredCount + 1, totalQuestions || answeredCount + 1)
    : answeredCount;
  const answerCharacterCount = inputValue.length;
  const answerWordCount = inputValue.trim() ? inputValue.trim().split(/\s+/).length : 0;

  const steps = [
    "Compiling code signals...",
    "Analyzing semantic reasoning...",
    "Evaluating problem solving vectors...",
    "Synthesizing final HirdUp score...",
    "Verification complete. Redirecting..."
  ];
  useEffect(() => {
    currentQuestionIdRef.current = currentQuestion?.id ?? null;
  }, [currentQuestion]);

  // Booth only: once the day's AI budget is spent the stub grades, and the note says so.
  // A failed or 404 call keeps the default note.
  useEffect(() => {
    if (!appConfig.boothMode) return;
    let cancelled = false;
    getBoothUsage()
      .then((usage) => {
        if (!cancelled && usage.cap_reached) setGradedNote(AI_BUDGET_NOTE);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // A new question loads its code: the remembered language's saved draft, else its starter.
  useEffect(() => {
    if (currentQuestion && shouldSubmitCodeText(currentQuestion)) {
      const questionLanguages = runnableLanguages(currentQuestion);
      if (questionLanguages.length > 0) {
        const remembered = backendSessionId
          ? readStorage(draftLanguageKey(backendSessionId, currentQuestion.id))
          : null;
        const first =
          isCodeLanguage(remembered) && questionLanguages.includes(remembered) ? remembered : questionLanguages[0];
        const saved = backendSessionId ? readStorage(draftKey(backendSessionId, currentQuestion.id, first)) : null;
        const text = saved ?? starterFor(currentQuestion, first);
        setLanguage(first);
        setDrafts({ [first]: text });
        setCodeText(text);
      } else {
        setLanguage(null);
        setDrafts({});
        setCodeText(initialCodeForQuestion(currentQuestion));
      }
    }
    setInputValue("");
    setSelectedOptionId(null);
    setRunResult(null);
  }, [currentQuestion, backendSessionId]);

  // Tab and Shift+Tab put the caret back where it belongs after the edit renders.
  useLayoutEffect(() => {
    const selection = pendingSelection.current;
    if (!selection || !editorRef.current) return;
    pendingSelection.current = null;
    editorRef.current.setSelectionRange(selection[0], selection[1]);
  }, [codeText]);

  // Runner state from /health when a runnable question opens. A slow check is
  // "unknown" (Run Code stays on) and is retried a few times.
  useEffect(() => {
    if (interviewMode !== "backend" || !currentQuestionRunnable) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const status = await getCodeRunnerStatus();
      if (cancelled) return;
      attempts += 1;
      setRunnerStatus((previous) => (status === "unknown" ? previous : status));
      if (status === "unknown" && attempts < 4) timer = setTimeout(() => void check(), 10_000);
    };
    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [interviewMode, currentQuestionRunnable]);

  // Offline, whether /health or a run said so: keep asking /health until the runner is
  // back, however many checks that takes, so Run Code returns without a reload.
  useEffect(() => {
    if (interviewMode !== "backend" || !currentQuestionRunnable || runnerStatus !== "offline") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer = setTimeout(async () => {
        const status = await getCodeRunnerStatus();
        if (cancelled) return;
        if (status === "ready") setRunnerStatus("ready");
        else schedule();
      }, runnerRecheckMs());
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [interviewMode, currentQuestionRunnable, runnerStatus]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRequestSearch({
      ready: true,
      mode: params.get("mode"),
      sessionId: params.get("sessionId"),
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    const switchToDemo = (notice?: string) => {
      if (cancelled) return;
      setInterviewMode("demo");
      setMessages(INITIAL_MESSAGES);
      setCurrentQuestion(null);
      setProgress(null);
      setBackendSessionId(null);
      setSessionMetadata(null);
      setBackendNotice(notice ?? null);
      setBackendError(null);
    };

    async function loadBackendSession() {
      if (!requestSearch.ready) return;

      setBackendError(null);
      setBackendNotice(null);

      if (requestSearch.mode === "demo") {
        switchToDemo();
        return;
      }

      setInterviewMode("loading");

      try {
        let sessionId = requestSearch.sessionId || getStoredActiveAssessmentSessionId();
        let detail: AssessmentSessionDetail | null = null;

        if (sessionId) {
          detail = await getAssessmentSession(sessionId);
        } else {
          detail = await getLatestAssessmentSession();
          sessionId = detail?.session.id ?? null;
        }

        if (cancelled) return;

        if (!detail || !sessionId) {
          switchToDemo("No active backend session found. Running local demo interview.");
          return;
        }

        if (isFinishedSessionStatus(detail.session.status)) {
          completeAssessment();
          clearStoredActiveAssessmentSessionId();
          setStoredFinishedAssessmentSessionId(detail.session.id);
          router.replace(`/dashboard/student/results?sessionId=${encodeURIComponent(detail.session.id)}`);
          return;
        }

        setStoredActiveAssessmentSessionId(detail.session.id);
        setBackendSessionId(detail.session.id);
        setSessionMetadata(detail.session.session_plan_metadata);
        setCurrentQuestion(detail.current_question);
        setProgress(detail.progress);
        setMessages(messagesFromSessionDetail(detail));
        setQuestionStartedAt(Date.now());
        setInterviewMode("backend");
      } catch (error) {
        if (cancelled) return;
        if (canUseAssessmentDemoFallback(error)) {
          switchToDemo("Assessment backend unavailable. Continuing in local demo mode.");
          return;
        }
        setInterviewMode("error");
        setBackendError(assessmentErrorMessage(error));
      }
    }

    loadBackendSession();

    return () => {
      cancelled = true;
    };
  }, [requestSearch, router, completeAssessment]);

  const handleBackendSend = async () => {
    if (!backendSessionId || !currentQuestion || isAnswerSubmitting || cameraConsentOpen) return;

    const submittedText = inputValue.trim();
    const shouldSendCode = shouldSubmitCodeText(currentQuestion);
    const isCurrentObjective = isObjectiveQuestion(currentQuestion);
    const submittedCode = shouldSendCode ? codeText.trim() : "";
    const submittedLanguage = runnableLanguages(currentQuestion).length > 0 ? activeLanguage : null;
    const questionLanguages = runnableLanguages(currentQuestion);
    if (isCurrentObjective && !selectedOptionId) {
      setBackendError("Select an option before submitting this question.");
      return;
    }
    if (submittedCode.length > SUBMIT_CODE_MAX_CHARS) {
      setBackendError(
        `Your code is ${submittedCode.length.toLocaleString()} characters; answers accept up to ${SUBMIT_CODE_MAX_CHARS.toLocaleString()}. Shorten it before submitting.`
      );
      return;
    }
    if (!isCurrentObjective && !submittedText && !submittedCode) {
      setBackendError(
        shouldSendCode
          ? "Add code or a short explanation before submitting this answer."
          : "Add an answer before submitting this question."
      );
      return;
    }

    setIsAnswerSubmitting(true);
    setBackendError(null);
    setBackendNotice(null);

    try {
      const durationSeconds = Math.max(1, Math.round((Date.now() - questionStartedAt) / 1000));
      const selectedOptionText = optionText(currentQuestion, selectedOptionId);
      const response = await submitAssessmentAnswer(backendSessionId, {
        assessment_question_id: currentQuestion.id,
        answer_text: submittedText || selectedOptionText || (submittedCode ? "Code solution submitted." : null),
        code_text: submittedCode || null,
        selected_option_id: isCurrentObjective ? selectedOptionId : null,
        // Always sent on runnable questions: the API defaults to Python otherwise.
        language: submittedLanguage,
        duration_seconds: durationSeconds,
        metadata: {
          source: "frontend",
          category: currentQuestion.category,
          question_type: currentQuestion.question_type,
          ui_mode: buildQuestionPresentation(currentQuestion).mode,
          expected_sections: answerGuidance.items,
          structured_answer_guidance_shown: !isCurrentObjective && !shouldSendCode,
          objective_question: isCurrentObjective,
          latest_run_result: runResult
            ? {
                status: runResult.status,
                passed_count: runResult.passed_count,
                failed_count: runResult.failed_count,
                total_count: runResult.total_count,
                runtime_ms: runResult.runtime_ms,
              }
            : null,
        },
      });

      const userMessage: Message = {
        id: Date.now(),
        role: "user",
        name: "Candidate",
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        content: [submittedText || selectedOptionText || "Code solution submitted."],
      };

      setInputValue("");
      setSelectedOptionId(null);
      setHiddenTests(hiddenTestsFromMetadata(response.answer?.metadata));
      // The answer is saved: its drafts are no longer needed.
      for (const draftLanguage of questionLanguages) {
        removeStorage(draftKey(backendSessionId, currentQuestion.id, draftLanguage));
      }
      if (questionLanguages.length > 0) removeStorage(draftLanguageKey(backendSessionId, currentQuestion.id));
      setProgress(response.progress);
      setCurrentQuestion(response.next_question);
      setQuestionStartedAt(Date.now());
      setMessages((prev) => {
        const next = [...prev, userMessage];
        if (response.next_question) {
          next.push(questionToMessage(response.next_question));
        } else {
          next.push({
            id: Date.now() + 1,
            role: "ai",
            name: "Interview Assistant",
            time: "Now",
            content: ["All planned questions are answered. Finish the assessment to unlock your results page."],
          });
        }
        return next;
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === "request_timeout") {
        // Not a dead backend: a slow save. Never drop to demo data here.
        setBackendError(
          "The server took too long to answer. Your answer may already be saved: reload the page to check before submitting again."
        );
      } else if (canUseAssessmentDemoFallback(error)) {
        setBackendNotice("Assessment backend unavailable. Switching to local demo mode.");
        setInterviewMode("demo");
      } else {
        setBackendError(assessmentErrorMessage(error));
      }
    } finally {
      setIsAnswerSubmitting(false);
    }
  };

  const handleRun = () => {
    if (!backendSessionId || !currentQuestion || !activeLanguage || runnerOffline || isRunning) return;
    setConsoleOpen(true);
    setBackendError(null);
    const lengthProblem = !codeText.trim()
      ? "Write some code before running it."
      : codeText.length > RUN_CODE_MAX_CHARS
        ? `Your code is ${codeText.length.toLocaleString()} characters; Run Code accepts up to ${RUN_CODE_MAX_CHARS.toLocaleString()}. Shorten it to run it.`
        : null;
    if (lengthProblem) {
      setRunResult({
        status: "rejected", passed_count: 0, failed_count: 0, total_count: 0, runtime_ms: 0,
        test_results: [], stdout: "", stderr: "", message: lengthProblem,
      });
      return;
    }
    const runQuestionId = currentQuestion.id;
    setIsRunning(true);
    runAssessmentCode(backendSessionId, runQuestionId, {
      language: activeLanguage,
      code: codeText,
    })
      .then((result) => {
        // A run that finishes after the question changed belongs to the old question.
        if (currentQuestionIdRef.current !== runQuestionId) return;
        setRunResult(result);
        setRunnerStatus(result.status === "offline" ? "offline" : "ready");
      })
      .catch((error) => {
        if (currentQuestionIdRef.current !== runQuestionId) return;
        const message =
          error instanceof ApiError && error.code === "request_timeout"
            ? "The code runner did not answer in time. Try again in a moment."
            : assessmentErrorMessage(error);
        setRunResult({
          status: "error",
          passed_count: 0,
          failed_count: 0,
          total_count: 0,
          runtime_ms: 0,
          test_results: [],
          stdout: "",
          stderr: "",
          message,
        });
      })
      .finally(() => setIsRunning(false));
  };

  /** Every edit is kept per language, in state and in localStorage. */
  const updateCode = (value: string) => {
    setCodeText(value);
    setDraftSaved(false);
    if (!activeLanguage) return;
    setDrafts((current) => ({ ...current, [activeLanguage]: value }));
    if (backendSessionId && currentQuestion) {
      writeStorage(draftKey(backendSessionId, currentQuestion.id, activeLanguage), value);
    }
  };

  /** Switching keeps the current language's text and loads the other's draft, else its starter. */
  const handleLanguageChange = (next: CodeLanguage) => {
    if (!displayQuestion || !activeLanguage || next === activeLanguage || isRunning) return;
    const kept = { ...drafts, [activeLanguage]: codeText };
    const stored =
      backendSessionId && currentQuestion ? readStorage(draftKey(backendSessionId, currentQuestion.id, next)) : null;
    const nextText = kept[next] ?? stored ?? starterFor(displayQuestion, next);
    setDrafts({ ...kept, [next]: nextText });
    setLanguage(next);
    setCodeText(nextText);
    setRunResult(null);
    if (backendSessionId && currentQuestion) {
      writeStorage(draftKey(backendSessionId, currentQuestion.id, activeLanguage), codeText);
      writeStorage(draftLanguageKey(backendSessionId, currentQuestion.id), next);
    }
  };

  /** Tab indents (two spaces) and Shift+Tab outdents inside the editor; Escape then Tab leaves it. */
  const handleEditorKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      tabReleased.current = true;
      return;
    }
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) {
      if (event.key !== "Shift") tabReleased.current = false;
      return;
    }
    if (tabReleased.current) {
      tabReleased.current = false;
      return;
    }
    event.preventDefault();
    const { selectionStart: start, selectionEnd: end, value } = event.currentTarget;
    if (!event.shiftKey && start === end) {
      pendingSelection.current = [start + EDITOR_INDENT.length, start + EDITOR_INDENT.length];
      updateCode(value.slice(0, start) + EDITOR_INDENT + value.slice(end));
      return;
    }
    // Indent or outdent every line the selection (or caret) touches.
    const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
    const lastChar = end > start && value[end - 1] === "\n" ? end - 1 : end;
    const newline = value.indexOf("\n", lastChar);
    const blockEnd = newline === -1 ? value.length : newline;
    const lines = value.slice(lineStart, blockEnd).split("\n");
    let firstShift = 0;
    let totalShift = 0;
    const nextLines = lines.map((line, index) => {
      if (!event.shiftKey) {
        if (index === 0) firstShift = EDITOR_INDENT.length;
        totalShift += EDITOR_INDENT.length;
        return EDITOR_INDENT + line;
      }
      const remove = line.startsWith(EDITOR_INDENT) ? EDITOR_INDENT.length : /^[ \t]/.test(line) ? 1 : 0;
      if (index === 0) firstShift = -remove;
      totalShift -= remove;
      return line.slice(remove);
    });
    if (totalShift === 0) return;
    const nextStart = Math.max(lineStart, start + firstShift);
    const nextEnd = Math.max(nextStart, end + totalShift);
    pendingSelection.current = [nextStart, nextEnd];
    updateCode(value.slice(0, lineStart) + nextLines.join("\n") + value.slice(blockEnd));
  };

  const handleSaveDraft = () => {
    if (activeLanguage && backendSessionId && currentQuestion) {
      writeStorage(draftKey(backendSessionId, currentQuestion.id, activeLanguage), codeText);
    }
    setDraftSaved(true);
    setTimeout(() => setDraftSaved(false), 2200);
  };

  const handleInsertAnswerOutline = () => {
    setInputValue((current) => {
      const trimmed = current.trim();
      return trimmed ? current : answerGuidance.outline;
    });
    setDraftSaved(false);
  };

  const completeMockAssessment = () => {
    setIsSubmitting(true);
    // Cycle through analysis steps
    let currentStep = 0;
    const interval = setInterval(() => {
      currentStep++;
      if (currentStep < steps.length) {
        setAnalysisStep(currentStep);
      } else {
        clearInterval(interval);
        completeAssessment();
        setTimeout(() => {
          router.push("/dashboard/student/results");
        }, 800);
      }
    }, 1200);
  };

  const handleSubmit = async () => {
    if (interviewMode === "error") return;
    if (interviewMode !== "backend") {
      completeMockAssessment();
      return;
    }

    if (!backendSessionId) {
      setBackendError("Assessment session not found. Start again from prep.");
      return;
    }

    if (currentQuestion) {
      setBackendError("Answer the current question before finishing the assessment.");
      return;
    }

    setBackendError(null);
    setBackendNotice(null);
    setIsSubmitting(true);

    try {
      // Open no-face / multi-face / facing-away spells go into the queue before the last flush,
      // and detection stops while the report is graded: the server takes no events after submit.
      faceCheck.pause();
      await flushIntegrityEvents();
      await submitAssessmentForReport(backendSessionId);
      completeAssessment();
      clearStoredActiveAssessmentSessionId();
      setStoredFinishedAssessmentSessionId(backendSessionId);
      router.push(`/dashboard/student/results?sessionId=${encodeURIComponent(backendSessionId)}`);
    } catch (error) {
      setIsSubmitting(false);
      if (canUseAssessmentDemoFallback(error)) {
        completeMockAssessment();
      } else {
        // The candidate stays on the page: detection starts again with a new tracker.
        faceCheck.resume();
        setBackendError(assessmentErrorMessage(error));
      }
    }
  };

  const finishAvailable = interviewMode === "backend" && !currentQuestion && Boolean(backendSessionId);
  const primaryActionLabel = finishAvailable ? "Finish Assessment" : "Submit Answer";
  const primaryActionDisabled =
    isSubmitting ||
    isAnswerSubmitting ||
    isRunning ||
    cameraConsentOpen ||
    interviewMode === "loading" ||
    interviewMode === "error" ||
    (interviewMode === "backend" && !currentQuestion && !finishAvailable);
  const handlePrimaryAction = () => {
    if (finishAvailable) {
      void handleSubmit();
      return;
    }
    if (interviewMode === "backend") {
      void handleBackendSend();
      return;
    }
    void handleSubmit();
  };

  return (
    <div
      data-interview-mode={interviewMode}
      onCopy={blockQuestionCopy}
      onCut={blockQuestionCopy}
      className="flex h-dvh flex-col overflow-hidden bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]"
    >
      {/* ── TopNav ─────────────────────────────────────────────────────── */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="glass z-50 flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-2 md:px-5"
      >
        {/* Left: Brand + Nav */}
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/dashboard/student/interview/prep" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97] md:w-auto md:pl-2.5 md:pr-3.5" aria-label="Exit assessment">
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            <span className="ml-1.5 hidden text-[14px] font-medium md:inline">Exit</span>
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-[var(--color-text-primary)]">
                HirdUp assessment
              </div>
              <div className="hidden text-[12px] text-[var(--color-text-secondary)] sm:block">
                Focused mode
              </div>
            </div>
          </div>
          <div className="hidden min-w-0 items-center gap-2 lg:flex">
            <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-secondary)] tabular-nums">
              Q{currentQuestionNumber || 0}/{totalQuestions || 0}
            </span>
            <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-primary)]">
              {questionPresentation.label}
            </span>
            {displayQuestion && (
              <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] capitalize text-[var(--color-text-secondary)]">
                {formatDisplayValue(displayQuestion.difficulty)}
              </span>
            )}
          </div>
        </div>

        {/* Right: Timer + Actions */}
        <div className="flex shrink-0 items-center gap-2 md:gap-3">
          <CountdownTimer initial={45 * 60} />

          {!finishAvailable && (
            <button
              onClick={handleSaveDraft}
              aria-label={draftSaved ? "Draft Saved" : "Save Draft"}
              className="flex h-9 items-center gap-2 rounded-full px-2.5 text-[14px] font-medium text-[var(--color-text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--color-bg-secondary)] hover:text-[var(--color-text-primary)] md:px-3.5"
            >
              <Save className="w-4 h-4" strokeWidth={1.5} aria-hidden />
              <span className="hidden md:inline">{draftSaved ? "Draft Saved" : "Save Draft"}</span>
            </button>
          )}

          <SubmitAnswerButton
            isSubmitting={isSubmitting || isAnswerSubmitting}
            disabled={primaryActionDisabled}
            isCodeFocused={isCodeFocused}
            label={primaryActionLabel}
            onClick={handlePrimaryAction}
          />
        </div>
      </motion.header>

      <div className="h-1 shrink-0 bg-[var(--color-bg-secondary)]">
        <div
          className="h-full origin-left bg-[var(--color-accent)] transition-transform duration-500 ease-out"
          style={{
            transform: `scaleX(${totalQuestions ? Math.min(1, answeredCount / totalQuestions) : 0})`,
          }}
        />
      </div>

      {/* ── Workspace ──────────────────────────────────────────────────── */}
      {(backendError || backendNotice || interviewMode === "loading" || hiddenTests || (isAnswerSubmitting && isRunnable)) && (
        <div className="border-b border-[var(--color-border)] bg-[var(--color-card)] px-6 py-3 text-[13px] text-[var(--color-text-secondary)]">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-1">
            {isAnswerSubmitting && isRunnable && (
              <span role="status" className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-text-secondary)]" aria-hidden />
                Saving your answer and running the hidden tests. This can take up to 15 seconds.
              </span>
            )}
            {hiddenTests && !isAnswerSubmitting && (
              <p role="status" className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium text-[var(--color-text-primary)]">{hiddenTestsText(hiddenTests)}</span>
                <span className="text-[var(--color-text-secondary)]">{hiddenTestsDetail(hiddenTests)}</span>
              </p>
            )}
            {interviewMode === "loading" && (
              <span className="text-[var(--color-text-secondary)]">Loading backend assessment session...</span>
            )}
            {backendError && (
              <span className="text-rose-600 dark:text-rose-400" role="alert">{backendError}</span>
            )}
            {backendNotice && (
              <span className="text-[var(--color-text-secondary)]">{backendNotice}</span>
            )}
          </div>
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 md:p-4 lg:flex-row lg:gap-4">

        {/* ── Left Panel: AI Chat (40%) ────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
          className={`min-h-0 w-full flex-col overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] ${
            isCodeFocused ? "flex lg:w-[400px] lg:shrink-0" : "hidden"
          }`}
        >
          {/* Panel Header */}
          <div className="px-5 py-3 border-b border-[var(--color-border)] flex justify-between items-center bg-[var(--color-card)] shrink-0">
            <h2 className="text-[13px] font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--color-accent-ink)]" strokeWidth={1.5} />
              Question Details
            </h2>
            <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-primary)]">
              {questionPresentation.label}
            </span>
          </div>

          {/* Thread / details area */}
          <div className="flex-1 overflow-y-auto p-5">
            <div className="space-y-4">
              <QuestionDetailCard question={displayQuestion} presentation={questionPresentation} compact />
              {isRunnable && <ExamplesCard examples={displayQuestion?.examples ?? []} />}
              {questionPresentation.codeSnippet && (
                <div className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-bg-dark)]">
                  <div className="border-b border-white/10 px-3 py-2 text-[12px] text-slate-400">
                    Provided snippet / logs
                  </div>
                  <pre className="max-h-44 overflow-auto p-3 text-[12px] leading-[1.55] text-slate-100">
                    {questionPresentation.codeSnippet}
                  </pre>
                </div>
              )}
              <div className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] p-3">
                <label htmlFor="approach-note" className="text-[13px] text-[var(--color-text-secondary)]">
                  Approach note
                </label>
                <textarea
                  id="approach-note"
                  data-integrity-allow-copy
                  onPaste={blockPaste("approach_note")}
                  onDrop={blockDrop("approach_note")}
                  onDragOver={preventDragOver}
                  value={inputValue}
                  onChange={(event) => {
                    setInputValue(event.target.value);
                    setDraftSaved(false);
                  }}
                  placeholder="Briefly explain your approach, assumptions, complexity, or debugging diagnosis."
                  className="mt-2 min-h-[128px] w-full resize-none rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 py-2 text-[13px] leading-[1.55] text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/15"
                />
              </div>
            </div>
          </div>

          {/* Helper footer */}
          <div className="p-4 border-t border-[var(--color-border)] bg-[var(--color-card)] shrink-0">
            <p className="text-[12px] leading-[1.5] text-[var(--color-text-muted)]">
              {isCodeFocused
                ? "Full chat is hidden in coding mode so the editor stays focused. Add only the code needed for this prompt."
                : "Use the answer panel to respond naturally. The code editor is hidden because this question does not require code."}
            </p>
          </div>
        </motion.section>

        {/* ── Right Panel: Code Editor (60%) ───────────────────────────── */}
        <motion.section
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className={`flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-[14px] border border-[var(--color-border)] ${
            isCodeFocused
              ? "bg-[#1E1E1E] border-[#333]"
              : "bg-[var(--color-card)]"
          }`}
        >
          {/* Editor / answer header */}
          <div
            className={`px-5 py-2.5 border-b justify-between items-center shrink-0 ${
              isCodeFocused
                ? "flex flex-wrap gap-2 border-[#333] bg-[#252526]"
                : "hidden border-[var(--color-border)] bg-[var(--color-card)]"
            }`}
          >
            {isCodeFocused ? (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-[#1E1E1E] rounded-t border-t-2 border-t-[var(--color-accent)]">
                    <FileCode2 className="w-3.5 h-3.5 text-[#E3B341]" strokeWidth={1.5} aria-hidden />
                    <span className="text-[13px] text-[#CCCCCC] font-mono">{editorFileName}</span>
                  </div>
                  {activeLanguage && languages.length > 1 && (
                    // The editor chrome is dark in both themes, so the kit's pill group takes dark tokens here.
                    <div className="dark min-w-0 max-w-full">
                      <SegmentedControl
                        ariaLabel="Language"
                        options={languages.map((value) => ({ value, label: LANGUAGE_LABELS[value] }))}
                        value={activeLanguage}
                        onChange={handleLanguageChange}
                        className="bg-[#1E1E1E]"
                      />
                    </div>
                  )}
                </div>
                {isRunnable ? (
                  <div className="flex shrink-0 items-center gap-3">
                    {runnerOffline && (
                      <span className="text-[12px] text-[#F48771]">{CODE_RUNNER_OFFLINE}</span>
                    )}
                    <motion.button
                      type="button"
                      onClick={handleRun}
                      whileHover={runnerOffline ? undefined : { scale: 1.02 }}
                      whileTap={runnerOffline ? undefined : { scale: 0.97 }}
                      disabled={isRunning || isAnswerSubmitting || runnerOffline || !backendSessionId || !currentQuestion}
                      aria-busy={isRunning}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#CCCCCC] bg-[#333] hover:bg-[#3c3c3c] border border-[#444] rounded-[6px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 font-mono"
                    >
                      {isRunning ? (
                        <motion.div
                          animate={{ rotate: 360 }}
                          transition={{ repeat: Infinity, duration: 0.8, ease: "linear" }}
                          className="w-3 h-3 border-2 border-[#CCCCCC] border-t-transparent rounded-full"
                          aria-hidden
                        />
                      ) : (
                        <Play className="w-3 h-3 fill-current" aria-hidden />
                      )}
                      {isRunning ? "Running tests..." : "Run Code"}
                    </motion.button>
                  </div>
                ) : (
                  <span className="max-w-[280px] text-right text-[12px] leading-snug text-[#A0A0A0]">
                    {gradedNote}
                  </span>
                )}
              </>
            ) : (
              <>
                <div>
                  <p className="text-[13px] font-bold text-[var(--color-text-primary)]">Your answer</p>
                  <p className="text-[12px] text-[var(--color-text-muted)]">
                    Conceptual, design, and communication questions use a focused text response.
                  </p>
                </div>
                <button
                  onClick={handleInsertAnswerOutline}
                  className="hidden items-center gap-2 rounded-[8px] border border-[var(--color-border)] px-3 py-2 text-[12px] font-semibold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-secondary)] sm:flex"
                >
                    <FileText className="h-4 w-4" strokeWidth={1.5} />
                    Use answer structure
                </button>
              </>
            )}
          </div>

          {/* Editor / answer body */}
          <div className="flex-1 flex overflow-hidden">
            {finishAvailable ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <div className="max-w-xl rounded-[14px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-6 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
                    <FileText className="h-5 w-5" strokeWidth={1.8} />
                  </div>
                  <p className="text-lg font-bold text-[var(--color-text-primary)]">All questions answered</p>
                  <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">
                    You have submitted {answeredCount}/{totalQuestions} questions. Use the Finish Assessment button in the header to finalize the session and generate your results.
                  </p>
                </div>
              </div>
            ) : isCodeFocused ? (
              <>
                {/* Line numbers: decoration only, scrolled in step with the textarea. */}
                <div
                  ref={gutterRef}
                  data-testid="editor-gutter"
                  aria-hidden="true"
                  className="w-12 shrink-0 overflow-hidden border-r border-[#2d2d2d] bg-[#1E1E1E] pr-3 pt-5 pb-10 text-right font-mono text-[13px] leading-[22px] text-[#858585] select-none"
                >
                  {Array.from({ length: Math.max(14, codeText.split("\n").length) }).map((_, i) => (
                    <div key={i}>{i + 1}</div>
                  ))}
                  <div className="h-10" />
                </div>
                <textarea
                  ref={editorRef}
                  data-integrity-allow-copy
                  onPaste={blockPaste("code_answer")}
                  onDrop={blockDrop("code_answer")}
                  onDragOver={preventDragOver}
                  value={codeText}
                  onChange={(event) => updateCode(event.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  onScroll={(event) => {
                    if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  wrap="off"
                  aria-label="Code answer editor"
                  aria-describedby="code-editor-keys"
                  placeholder={
                    isRunnable
                      ? `${commentPrefix(activeLanguage)} Write your ${activeLanguage ? LANGUAGE_LABELS[activeLanguage] : ""} solution here.`
                      : "Write the implementation, patch or pseudocode for this question here."
                  }
                  className="h-full min-w-0 flex-1 resize-none overflow-auto whitespace-pre border-0 bg-[#1E1E1E] p-5 font-mono text-[13px] leading-[22px] text-[#D4D4D4] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-accent)]"
                />
                <span id="code-editor-keys" className="sr-only">
                  Tab inserts two spaces and Shift+Tab removes them. Press Escape, then Tab, to leave the editor.
                </span>
              </>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
                <SimpleQuestionCard
                  question={displayQuestion}
                  presentation={questionPresentation}
                  current={currentQuestionNumber}
                  total={totalQuestions}
                />
                {isObjective ? (
                  <ObjectiveOptions
                    question={displayQuestion}
                    selectedOptionId={selectedOptionId}
                    onSelect={(optionId) => {
                      setSelectedOptionId(optionId);
                      setDraftSaved(false);
                    }}
                  />
                ) : (
                  <>
                    <div className="flex shrink-0 items-center justify-between gap-3">
                      <div>
                        <label htmlFor="written-answer" className="text-[15px] font-semibold text-[var(--color-text-primary)]">Your Answer</label>
                        <p className="text-[12px] text-[var(--color-text-muted)]">{answerGuidance.expectation}</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleInsertAnswerOutline}
                        disabled={Boolean(inputValue.trim())}
                        className="hidden items-center gap-2 rounded-[8px] border border-[var(--color-border)] px-3 py-2 text-[12px] font-semibold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-45 sm:flex"
                      >
                        <FileText className="h-4 w-4" strokeWidth={1.5} />
            Use answer structure
                      </button>
                    </div>
                    <textarea
                      id="written-answer"
                      data-integrity-allow-copy
                      onPaste={blockPaste("written_answer")}
                      onDrop={blockDrop("written_answer")}
                      onDragOver={preventDragOver}
                      value={inputValue}
                      onChange={(event) => {
                        setInputValue(event.target.value);
                        setDraftSaved(false);
                      }}
                      placeholder="Write your answer here. Include your approach, tradeoffs, edge cases, and examples."
                      className="min-h-[220px] flex-1 resize-none rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 text-[15px] leading-[1.65] text-[var(--color-text-primary)] outline-none transition placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/15"
                    />
                    <AnswerGuideDisclosure guidance={answerGuidance} onUseTemplate={handleInsertAnswerOutline} />
                  </>
                )}
              </div>
            )}
          </div>

          {finishAvailable ? null : isCodeFocused ? (
            <div className="shrink-0 border-t border-[#333]">
              <button
                type="button"
                aria-expanded={consoleOpen}
                onClick={() => setConsoleOpen((v) => !v)}
                className="w-full h-10 bg-[#252526] hover:bg-[#2D2D30] flex items-center justify-between px-5 transition-colors"
              >
                <div className="flex items-center gap-2 text-[13px] font-medium text-[#CCCCCC]">
                  <Terminal className="w-4 h-4 text-[#858585]" strokeWidth={1.5} />
                  Console Output
                </div>
                {consoleOpen
                  ? <ChevronDown className="w-4 h-4 text-[#858585]" />
                  : <ChevronUp className="w-4 h-4 text-[#858585]" />
                }
              </button>

              <AnimatePresence>
                {consoleOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 180, opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden bg-[#1A1A1A]"
                  >
                    <div role="log" aria-label="Console output" data-integrity-allow-copy className="p-4 space-y-1.5 overflow-y-auto h-full">
                      {runResultLines(runResult, {
                        runnable: isRunnable,
                        isRunning,
                        runnerOffline,
                        exampleCount: displayQuestion?.examples?.length ?? 0,
                        gradedNote,
                      }).map((line, i) => (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.05 }}
                          className={`whitespace-pre-wrap break-words font-mono text-[12px] ${
                            line.type === "success" ? "text-[#4EC9B0]" :
                            line.type === "info" ? "text-[#858585]" : "text-[#F48771]"
                          }`}
                        >
                          {line.text}
                        </motion.div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="flex items-center justify-between gap-3 bg-[#252526] px-5 py-3">
                <span className="hidden text-[12px] text-[#858585] md:block">
                  {isRunnable
                    ? runnerOffline
                      ? `${CODE_RUNNER_OFFLINE}. Submit Answer still saves your code; its tests run when the report is generated.`
                      : "Run Code runs the examples only. Submit Answer also runs the hidden tests."
                    : `${gradedNote}. No code is run for this question.`}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-3">
              <div className="min-w-0 text-[12px] text-[var(--color-text-muted)]">
                <span className="font-semibold text-[var(--color-text-secondary)]">
                  {draftSaved ? "Draft saved" : inputValue.trim() || selectedOptionId ? "Unsaved changes" : "No answer yet"}
                </span>
                <span className="mx-2 text-[var(--color-border)]">|</span>
                <span>{answerWordCount} words</span>
                <span className="mx-2 text-[var(--color-border)]">|</span>
                <span>{answerCharacterCount} characters</span>
              </div>
              {!isObjective && (
              <div className="flex flex-wrap items-center gap-2 sm:hidden">
                <button
                  type="button"
                  onClick={handleInsertAnswerOutline}
                  disabled={Boolean(inputValue.trim())}
                  className="inline-flex items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-[12px] font-bold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-45 sm:hidden"
                >
                  <FileText className="h-4 w-4" strokeWidth={1.5} />
                  Template
                </button>
              </div>
              )}
            </div>
          )}
        </motion.section>

      </main>

      {/* Bottom bar: integrity notices on the left, the camera self-view in the corner. In the
          layout flow, so neither covers the question, the answer fields or the buttons. */}
      {(interviewMode === "backend" || integrityNotice) && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-3 pb-3 sm:flex-nowrap sm:gap-3 md:px-4 md:pb-4">
          {/* On a phone a notice takes its own row above the self-view instead of squeezing beside it. */}
          <div
            role="status"
            aria-live="polite"
            className={`min-w-0 flex-1 ${integrityNotice ? "basis-full sm:basis-auto" : ""}`}
          >
            {integrityNotice && (
              <p className="inline-block rounded-[10px] bg-[var(--color-warning-light)] px-3 py-2 text-[13px] leading-snug text-[var(--color-text-primary)]">
                {integrityNotice}
              </p>
            )}
          </div>
          {interviewMode === "backend" && faceCheck.cameraState !== "consent" && (
            <CameraSelfView
              cameraState={faceCheck.cameraState}
              status={faceCheck.status}
              videoRef={faceCheck.videoRef}
              onTurnOn={() => void faceCheck.turnOn()}
            />
          )}
        </div>
      )}

      {cameraConsentOpen && (
        <CameraConsent
          starting={faceCheck.cameraState === "starting"}
          onTurnOn={() => void handleCameraTurnOn()}
          onDecline={handleCameraDecline}
        />
      )}

      <InterviewDebugLauncher
        metadata={{
          session_plan_metadata: sessionMetadata,
          current_question: currentQuestion
            ? {
                id: currentQuestion.id,
                category: currentQuestion.category,
                question_type: currentQuestion.question_type,
                difficulty: currentQuestion.difficulty,
                expected_concepts: currentQuestion.expected_concepts,
              }
            : null,
          mode: interviewMode,
        }}
      />
      
      <AnimatePresence>
        {isSubmitting && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--color-bg-primary)] p-6 text-center"
            role="status"
            aria-live="polite"
          >
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)]" aria-hidden />
            <h2 className="mt-8 text-[28px] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">Analyzing Results</h2>
            <p className="mt-2 text-[17px] text-[var(--color-text-secondary)]">{steps[analysisStep]}</p>
            <div className="mt-8 flex justify-center gap-1.5" aria-hidden>
              {steps.map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${
                    i <= analysisStep ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]"
                  }`}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
