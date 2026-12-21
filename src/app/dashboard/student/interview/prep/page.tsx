"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  UserCheck,
  WifiOff,
  Zap,
} from "lucide-react";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  getLatestAssessmentSession,
  setStoredActiveAssessmentSessionId,
  startAssessmentSession,
} from "@/lib/api/assessment-service";
import { logout } from "@/lib/api/auth-service";
import { ApiError } from "@/lib/api/errors";
import { getCandidateProfile, isCandidateProfileMissing } from "@/lib/api/profile-service";
import { AssessmentSessionDetail, CandidateProfile } from "@/lib/api/types";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";

type PrepView =
  | "loading"
  | "ready"
  | "continue"
  | "missing_profile"
  | "auth_expired"
  | "forbidden"
  | "conflict"
  | "network"
  | "unknown";

type PrepState = {
  view: PrepView;
  title: string;
  message: string;
};

const loadingSteps = [
  "Loading profile",
  "Checking existing session",
  "Matching role and skills",
  "Preparing assessment",
];

function isActiveSession(detail: AssessmentSessionDetail | null): boolean {
  return detail?.session.status === "in_progress" || detail?.session.status === "created";
}

function sessionHasCodingQuestion(detail: AssessmentSessionDetail | null): boolean {
  if (!detail) return false;
  if (detail.questions.some((question) => question.question_type === "coding")) return true;
  const questionTypePlan = detail.session.session_plan_metadata?.question_type_plan;
  return Array.isArray(questionTypePlan) && questionTypePlan.includes("coding");
}

function isProfileReady(profile: CandidateProfile | null): boolean {
  return Boolean(
    profile?.profile_complete &&
      profile.target_role &&
      profile.tech_stack.length > 0 &&
      profile.skills.length > 0 &&
      profile.gpa !== null &&
      profile.gpa_scale !== null
  );
}

function apiMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.message ? error.message : fallback;
}

function isTransientAssessmentPrepError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.isNetworkError || error.status === undefined || Boolean(error.status && error.status >= 500))
  );
}

async function withTransientRetry<T>(
  operation: () => Promise<T>,
  options: {
    attempts?: number;
    delayMs?: number;
    onRetry?: (attempt: number, error: unknown) => void;
  } = {}
): Promise<T> {
  const attempts = options.attempts ?? 4;
  const delayMs = options.delayMs ?? 650;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientAssessmentPrepError(error) || attempt >= attempts) {
        throw error;
      }
      options.onRetry?.(attempt, error);
      await new Promise((resolve) => window.setTimeout(resolve, delayMs * attempt));
    }
  }

  throw lastError;
}

function classifyBlockingError(error: unknown): PrepState {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        view: "auth_expired",
        title: "Your session expired",
        message: "Please sign in again to continue your assessment.",
      };
    }
    if (error.status === 403) {
      return {
        view: "forbidden",
        title: "Assessment unavailable",
        message: "This assessment is only available to candidate accounts.",
      };
    }
    if (error.status === 404) {
      return {
        view: "missing_profile",
        title: "Complete your profile first",
        message: "We need your target role and tech stack to generate a role-specific assessment.",
      };
    }
    if (error.status === 409) {
      const message = apiMessage(error, "We could not prepare this assessment right now.");
      if (message.includes("GPA")) {
        return {
          view: "missing_profile",
          title: "Add your GPA first",
          message: `${message} GPA counts for 30% of your Verified Score.`,
        };
      }
      if (message.toLowerCase().includes("profile")) {
        return {
          view: "missing_profile",
          title: "Complete your profile first",
          message: "We need your target role, skills, and tech stack to generate a role-specific assessment.",
        };
      }
      return {
        view: "conflict",
        title: "Assessment needs attention",
        message,
      };
    }
    if (error.status === 422) {
      return {
        view: "conflict",
        title: "Assessment needs attention",
        message: apiMessage(error, "We could not prepare this assessment right now."),
      };
    }
    if (error.isNetworkError || error.status === undefined || (error.status && error.status >= 500)) {
      return {
        view: "network",
        title: "We could not load your assessment",
        message: apiMessage(error, "Backend assessment setup is temporarily unavailable. Your profile is safe."),
      };
    }
    return {
      view: "unknown",
      title: "Something went wrong",
      message: apiMessage(error, "We could not prepare your assessment. Please retry."),
    };
  }
  return {
    view: "unknown",
    title: "Something went wrong",
    message: "We could not prepare your assessment. Please retry.",
  };
}

function normalizeLabel(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  return value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function focusAreas(profile: CandidateProfile | null, session: AssessmentSessionDetail | null): string[] {
  const metadata = session?.session.session_plan_metadata ?? {};
  const categoryPlan = readStringArray(metadata.category_plan);
  if (categoryPlan.length) {
    return Array.from(new Set(categoryPlan.map((item) => normalizeLabel(item, item)))).slice(0, 6);
  }

  const stack = new Set((profile?.tech_stack ?? []).map((item) => item.toLowerCase()));
  const role = (profile?.target_role ?? "").toLowerCase();
  const areas = new Set<string>();
  if (role.includes("full") || stack.has("react") || stack.has("next.js") || stack.has("nextjs")) areas.add("Frontend");
  if (role.includes("full") || role.includes("back") || stack.has("fastapi")) areas.add("Backend API");
  if (stack.has("postgresql") || stack.has("postgres") || stack.has("sql")) areas.add("Database");
  areas.add("Debugging");
  areas.add("System Design");
  areas.add("Communication");
  return Array.from(areas).slice(0, 6);
}

function estimatedMinutes(session: AssessmentSessionDetail | null): string {
  const totalSeconds = session?.questions.reduce((sum, question) => sum + (question.time_limit_seconds || 0), 0) ?? 0;
  if (totalSeconds > 0) {
    const minutes = Math.round(totalSeconds / 60);
    return `${Math.max(30, minutes)} minutes`;
  }
  return "45-60 minutes";
}

function DetailCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="px-5 py-4">
      <dt className="text-[13px] text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="mt-1 text-[17px] font-medium leading-6 text-[var(--color-text-primary)]">{value}</dd>
      {sub && <dd className="mt-0.5 text-[13px] text-[var(--color-text-secondary)]">{sub}</dd>}
    </div>
  );
}

function StateIcon({ view }: { view: PrepView }) {
  if (view === "auth_expired" || view === "forbidden" || view === "conflict" || view === "unknown") {
    return <AlertCircle className="h-4 w-4" strokeWidth={1.75} />;
  }
  if (view === "network") return <WifiOff className="h-4 w-4" strokeWidth={1.75} />;
  if (view === "missing_profile") return <UserCheck className="h-4 w-4" strokeWidth={1.75} />;
  return <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />;
}

function stateTone(view: PrepView) {
  if (view === "network") return { text: "text-rose-600 dark:text-rose-400", alert: "bg-rose-500/10 text-rose-800 dark:text-rose-200" };
  if (view === "auth_expired" || view === "forbidden" || view === "missing_profile" || view === "conflict" || view === "unknown") {
    return { text: "text-[var(--color-warning)]", alert: "bg-[var(--color-warning-light)] text-[var(--color-text-primary)]" };
  }
  if (view === "ready" || view === "continue") {
    return { text: "text-[var(--color-verified)]", alert: "bg-[var(--color-verified-light)] text-[var(--color-text-primary)]" };
  }
  return { text: "text-[var(--color-text-secondary)]", alert: "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]" };
}

export default function AssessmentSetupPage() {
  const router = useRouter();
  const [prepState, setPrepState] = useState<PrepState>({
    view: "loading",
    title: "Preparing assessment",
    message: "Loading profile",
  });
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [latestSession, setLatestSession] = useState<AssessmentSessionDetail | null>(null);
  const [loadStepIndex, setLoadStepIndex] = useState(0);
  const [stillPreparing, setStillPreparing] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const boothVisit = useBoothVisit();
  const shortAssessment = boothVisit?.path === "quick";

  const loadPrepState = useCallback(async () => {
    setPrepState({ view: "loading", title: "Preparing assessment", message: loadingSteps[0] });
    setLoadStepIndex(0);
    setStillPreparing(false);
    setProfile(null);
    setLatestSession(null);

    try {
      setLoadStepIndex(0);
      const candidateProfile = await withTransientRetry(
        () => getCandidateProfile(),
        {
          onRetry: (attempt) => {
            setPrepState({
              view: "loading",
              title: "Preparing assessment",
              message: `Loading profile again (${attempt + 1}/4)`,
            });
          },
        }
      );
      setProfile(candidateProfile);

      if (!isProfileReady(candidateProfile)) {
        setPrepState({
          view: "missing_profile",
          title: "Complete your profile first",
          message: "We need your target role, skills, and tech stack to generate a role-specific assessment.",
        });
        return;
      }

      setLoadStepIndex(1);
      let session: AssessmentSessionDetail | null = null;
      try {
        session = await withTransientRetry(
          () => getLatestAssessmentSession(),
          {
            onRetry: (attempt) => {
              setPrepState({
                view: "loading",
                title: "Preparing assessment",
                message: `Checking latest session again (${attempt + 1}/4)`,
              });
            },
          }
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          session = null;
        } else {
          throw error;
        }
      }
      const activeSessionIsStale = isActiveSession(session) && !sessionHasCodingQuestion(session);
      setLatestSession(activeSessionIsStale ? null : session);

      setLoadStepIndex(2);
      setLoadStepIndex(3);

      if (isActiveSession(session) && !activeSessionIsStale) {
        setPrepState({
          view: "continue",
          title: "Continue your assessment",
          message: "You already have an assessment in progress.",
        });
        return;
      }

      setPrepState({
        view: "ready",
        title: "Start your assessment",
        message: activeSessionIsStale
          ? "A refreshed assessment is ready with a coding task included."
          : "Your assessment has been prepared from your profile, target role, and tech stack.",
      });
    } catch (error) {
      if (isCandidateProfileMissing(error)) {
        setPrepState({
          view: "missing_profile",
          title: "Complete your profile first",
          message: "We need your target role and tech stack to generate a role-specific assessment.",
        });
        return;
      }
      setPrepState(classifyBlockingError(error));
    }
  }, []);

  useEffect(() => {
    loadPrepState();
  }, [loadPrepState]);

  useEffect(() => {
    if (prepState.view !== "loading") {
      setStillPreparing(false);
      return;
    }
    const timer = window.setTimeout(() => setStillPreparing(true), 5000);
    return () => window.clearTimeout(timer);
  }, [prepState.view]);

  const details = useMemo(() => {
    const session = latestSession?.session;
    const questionCount = session?.total_questions || latestSession?.questions.length || 6;
    return {
      role: profile?.target_role ?? session?.target_role ?? "Target role missing",
      stack: profile?.tech_stack?.length ? profile.tech_stack.join(", ") : "Tech stack missing",
      difficulty: normalizeLabel(session?.selected_difficulty ?? "intermediate", "Intermediate"),
      questions: shortAssessment ? "Short assessment: 3 questions" : `${questionCount} questions`,
      duration: shortAssessment ? "About 7 minutes" : estimatedMinutes(latestSession),
      focus: focusAreas(profile, latestSession),
      experience: normalizeLabel(profile?.experience_level ?? session?.experience_level ?? "student", "Student"),
    };
  }, [latestSession, profile, shortAssessment]);

  const canStartOrContinue = prepState.view === "ready" || prepState.view === "continue";
  const isBlocking = !canStartOrContinue && prepState.view !== "loading";

  const handleStartOrContinue = async () => {
    if (isStarting || !canStartOrContinue) return;
    setIsStarting(true);

    try {
      const activeSession = isActiveSession(latestSession) && sessionHasCodingQuestion(latestSession)
        ? latestSession
        : null;
      if (activeSession) {
        setStoredActiveAssessmentSessionId(activeSession.session.id);
        router.push(`/dashboard/student/interview?sessionId=${encodeURIComponent(activeSession.session.id)}`);
        return;
      }

      const detail = await withTransientRetry(
        () =>
          startAssessmentSession({
            force_new: isActiveSession(latestSession),
            ...(shortAssessment ? { length: "short" as const } : {}),
          }),
        {
          onRetry: (attempt) => {
            setPrepState({
              view: "loading",
              title: "Starting assessment",
              message: `Starting assessment again (${attempt + 1}/4)`,
            });
          },
        }
      );
      setStoredActiveAssessmentSessionId(detail.session.id);
      router.push(`/dashboard/student/interview?sessionId=${encodeURIComponent(detail.session.id)}`);
    } catch (error) {
      setPrepState(classifyBlockingError(error));
    } finally {
      setIsStarting(false);
    }
  };

  const handleSignInAgain = () => {
    logout();
    router.push("/login");
  };

  const primaryAction = () => {
    if (prepState.view === "auth_expired") {
      return { label: "Sign in again", onClick: handleSignInAgain, icon: ArrowRight };
    }
    if (prepState.view === "missing_profile") {
      return { label: "Complete Profile", onClick: () => router.push("/onboarding"), icon: ArrowRight };
    }
    if (prepState.view === "network" || prepState.view === "conflict" || prepState.view === "unknown") {
      return { label: "Retry", onClick: loadPrepState, icon: RefreshCw };
    }
    if (prepState.view === "continue") {
      return { label: isStarting ? "Continuing..." : "Continue Assessment", onClick: handleStartOrContinue, icon: ArrowRight };
    }
    if (prepState.view === "ready") {
      return { label: isStarting ? "Starting..." : "Start Assessment", onClick: handleStartOrContinue, icon: Zap };
    }
    return null;
  };

  const primary = primaryAction();
  const tone = stateTone(prepState.view);

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1080px] flex-col gap-8 px-4 py-8 md:px-8 md:py-10">
      <Breadcrumbs
        backHref="/dashboard/student"
        items={[
          { label: "Dashboard", href: "/dashboard/student" },
          { label: "Assessment" },
        ]}
      />

      {prepState.view === "loading" ? (
        <section className="mx-auto w-full max-w-[480px] py-10 text-center">
          <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden />
          <h1 className="mt-5 text-[28px] font-semibold tracking-[-0.02em]">Preparing assessment</h1>
          <p className="mt-2 text-[15px] text-[var(--color-text-secondary)]" aria-live="polite">
            {stillPreparing ? "Still preparing" : loadingSteps[loadStepIndex]}
          </p>
          <ol className="mt-6 space-y-2 text-left">
            {loadingSteps.map((step, index) => (
              <li
                key={step}
                className={`flex items-center gap-3 rounded-control px-4 py-2.5 text-[15px] ${
                  index <= loadStepIndex ? "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"
                }`}
              >
                <CheckCircle2
                  className={`h-4 w-4 ${index < loadStepIndex ? "text-[var(--color-verified)]" : "text-[var(--color-text-secondary)]"}`}
                  strokeWidth={1.75}
                />
                {step}
              </li>
            ))}
          </ol>
          {stillPreparing && (
            <Button variant="secondary" className="mt-6" onClick={loadPrepState}>
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
              Retry
            </Button>
          )}
        </section>
      ) : (
        <section className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            <p className={`flex items-center gap-2 text-[14px] ${tone.text}`}>
              <StateIcon view={prepState.view} />
              {isBlocking ? "Action required" : prepState.view === "continue" ? "Session found" : "Assessment ready"}
            </p>
            <h1 className="mt-2 max-w-3xl text-[32px] font-semibold leading-[1.1] tracking-[-0.025em] md:text-[40px]">{prepState.title}</h1>
            <p className="mt-3 max-w-2xl text-[17px] leading-[1.47] text-[var(--color-text-secondary)]">{prepState.message}</p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              {primary && (
                <Button size="lg" onClick={primary.onClick} disabled={isStarting}>
                  {primary.label}
                </Button>
              )}
              <Button href="/dashboard/student" variant={prepState.view === "forbidden" ? "primary" : "secondary"} size="lg">
                Back to Dashboard
              </Button>
            </div>

            {!isBlocking && (
              <Card className="mt-8 !p-0">
                <dl className="grid divide-y divide-[var(--color-border-subtle)] sm:grid-cols-2 sm:divide-y-0">
                  <DetailCard label="Target role" value={details.role} sub="From your candidate profile" />
                  <DetailCard label="Tech stack" value={details.stack} sub="Used to focus question selection" />
                  <DetailCard label="Difficulty" value={details.difficulty} sub={details.experience} />
                  <DetailCard label="Questions and time" value={details.questions} sub={details.duration} />
                </dl>
                <div className="border-t border-[var(--color-border-subtle)] px-5 py-4">
                  <div className="text-[13px] text-[var(--color-text-secondary)]">Focus areas</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {details.focus.map((area) => (
                      <span key={area} className="rounded-full bg-[var(--color-bg-secondary)] px-3 py-1 text-[13px] text-[var(--color-text-primary)]">
                        {area}
                      </span>
                    ))}
                  </div>
                </div>
              </Card>
            )}

            {isBlocking && (
              <div role={prepState.view === "auth_expired" ? "alert" : undefined} className={`mt-8 rounded-card p-5 text-[15px] leading-6 ${tone.alert}`}>
                <p className="font-medium">{prepState.message}</p>
                {prepState.view === "missing_profile" && (
                  <p className="mt-2 text-[var(--color-text-secondary)]">
                    Complete onboarding so the backend can select questions from your target role, skills, and tech stack.
                  </p>
                )}
              </div>
            )}

            {prepState.view === "continue" && latestSession && (
              <Card tone="mist" className="mt-4">
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-[13px] text-[var(--color-text-secondary)]">Answered</dt>
                    <dd className="mt-1 text-[22px] font-semibold tabular-nums">
                      {latestSession.progress.answered}/{latestSession.progress.total}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-[var(--color-text-secondary)]">Status</dt>
                    <dd className="mt-1 text-[17px] font-medium">{normalizeLabel(latestSession.session.status, "In Progress")}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-[var(--color-text-secondary)]">Saved</dt>
                    <dd className="mt-1 text-[17px] font-medium">Backend session</dd>
                  </div>
                </dl>
              </Card>
            )}

            <RagDebugPanel
              title="Assessment Session Plan"
              summary="Question source and RAG selection metadata for the latest backend session."
              className="mt-4"
              metadata={latestSession?.session.session_plan_metadata}
            />
          </div>

          <aside className="hidden lg:block">
            <Card tone="mist" padding="lg">
              <h2 className="text-title">Assessment blueprint</h2>
              <p className="mt-2 text-[15px] leading-6 text-[var(--color-text-secondary)]">
                Your saved profile decides which role-specific questions you get. Progress is saved as you go.
              </p>
              <ul className="mt-5 space-y-3">
                {[
                  "Questions picked from your profile",
                  "Role and stack focused prompts",
                  "Written and code answers saved",
                  "Verified report when you finish",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2.5 text-[15px]">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-verified)]" strokeWidth={1.75} />
                    {item}
                  </li>
                ))}
              </ul>
            </Card>
          </aside>
        </section>
      )}
    </div>
  );
}
