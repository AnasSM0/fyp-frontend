"use client";

import { getMyRank, recruiterMarketplaceErrorMessage, respondToBid } from "@/lib/api/recruiter-marketplace-service";
import type { CandidateRank } from "@/lib/api/types";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Eye,
  Search,
  TrendingUp,
} from "lucide-react";
import { JourneyChecklist } from "@/components/dashboard/journey-checklist";
import { MarketplaceStatusBadge } from "@/components/dashboard/marketplace-status-badge";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import {
  canUseProfileDemoFallback,
  getCandidateProfile,
  isCandidateProfileMissing,
  profileErrorMessage,
} from "@/lib/api/profile-service";
import {
  canUseAssessmentDemoFallback,
  getLatestAssessmentSession,
} from "@/lib/api/assessment-service";
import {
  canUseEvaluationDemoFallback,
  getLatestEvaluationReport,
} from "@/lib/api/evaluation-service";
import {
  canUseCandidateInvitesDemoFallback,
  getCandidateInvites,
} from "@/lib/api/invite-service";
import { canUseActivityDemoFallback, getMyActivity } from "@/lib/api/activity-service";
import {
  canUseEmbeddingDemoFallback,
  getCandidateEmbeddingStatus,
} from "@/lib/api/embedding-service";
import {
  ActivityFeedResponse,
  AssessmentSessionDetail,
  CandidateEmbeddingStatus,
  CandidateInvite,
  CandidateProfile,
  EvaluationReportDetail,
} from "@/lib/api/types";
import {
  activityEventToViewModel,
  candidateInviteToViewModel,
  CandidateActivityViewModel,
  CandidateInviteViewModel,
} from "@/lib/candidate-view-adapters";
import { visibilityScoreFromReport } from "@/lib/report-display-adapter";
import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";

type ProfileLoadState = "loading" | "ready" | "missing" | "fallback" | "error";

export default function StudentDashboardPage() {
  const {
    profileComplete,
    assessmentComplete,
    reportReviewed,
    profilePublished,
    visibilityScore,
    recruiterViews,
    availabilityStatus,
    invites,
    activityEvents,
    completeProfile,
    publishProfile,
    respondToInvite,
  } = useMarketplaceStore();
  const [backendProfileComplete, setBackendProfileComplete] = useState<boolean | null>(null);
  const [backendProfile, setBackendProfile] = useState<CandidateProfile | null>(null);
  const [backendSession, setBackendSession] = useState<AssessmentSessionDetail | null>(null);
  const [backendReport, setBackendReport] = useState<EvaluationReportDetail | null>(null);
  const [backendInvites, setBackendInvites] = useState<CandidateInvite[] | null>(null);
  const [backendActivity, setBackendActivity] = useState<ActivityFeedResponse | null>(null);
  const [embeddingStatus, setEmbeddingStatus] = useState<CandidateEmbeddingStatus | null>(null);
  const [profileLoadState, setProfileLoadState] = useState<ProfileLoadState>("loading");
  const [profileLoadMessage, setProfileLoadMessage] = useState<string | null>(null);

  const usingDemoFallback = profileLoadState === "fallback";
  const backendDataReady = profileLoadState === "ready" || profileLoadState === "missing" || profileLoadState === "error";
  const backendInviteCards: CandidateInviteViewModel[] | null = backendInvites
    ? backendInvites.map(candidateInviteToViewModel)
    : null;
  const pendingInvites = backendInviteCards
    ? backendInviteCards.filter((invite) => invite.status === "pending")
    : usingDemoFallback
      ? invites.filter((invite) => invite.status === "pending")
      : [];
  const answeredInvites = backendInviteCards
    ? backendInviteCards.filter((invite) => invite.status !== "pending")
    : usingDemoFallback
      ? invites.filter((invite) => invite.status !== "pending")
      : [];
  const backendActivityCards: CandidateActivityViewModel[] | null = backendActivity
    ? backendActivity.items.map(activityEventToViewModel)
    : null;
  const dashboardActivity = backendActivityCards ?? (usingDemoFallback ? activityEvents : []);
  const effectiveProfileComplete = usingDemoFallback ? profileComplete : Boolean(backendProfileComplete);
  const effectiveAssessmentComplete =
    usingDemoFallback ? assessmentComplete : backendSession?.session.status === "completed";
  const effectiveReportReviewed = usingDemoFallback ? reportReviewed : Boolean(backendReport);
  const effectiveProfilePublished =
    backendReport?.published ??
    (embeddingStatus
      ? Boolean(embeddingStatus.latest_published_report_id && embeddingStatus.profile_visible)
      : usingDemoFallback
        ? profilePublished
        : false);
  const effectiveVisibilityScore = backendReport
    ? visibilityScoreFromReport(backendReport, 0)
    : usingDemoFallback
      ? visibilityScore
      : 0;
  const effectiveRecruiterViews = backendActivityCards ? backendActivityCards.length : usingDemoFallback ? recruiterViews : 0;
  const latestSessionId = backendSession?.session.id;
  const [rank, setRank] = useState<CandidateRank | null>(null);
  useEffect(() => {
    getMyRank()
      .then(setRank)
      .catch(() => setRank(null));
  }, [backendReport?.id, backendReport?.published]);

  const scoreMetricValue = backendReport
    ? String(Math.round(backendReport.verified_score))
    : usingDemoFallback && assessmentComplete
      ? "95"
      : "–";
  const scoreMetricDetail = backendReport
    ? "From your latest report"
    : usingDemoFallback && assessmentComplete
      ? "Demo fallback mode"
      : backendDataReady || usingDemoFallback
        ? "No verified score yet"
        : "Loading";

  const [inviteActionError, setInviteActionError] = useState<string | null>(null);
  const handleDashboardInviteResponse = async (inviteId: string, status: "accepted" | "declined") => {
    if (backendInvites) {
      try {
        await respondToBid(inviteId, status);
        setBackendInvites((items) =>
          items ? items.map((item) => (item.id === inviteId ? { ...item, status } : item)) : items
        );
      } catch (error) {
        setInviteActionError(recruiterMarketplaceErrorMessage(error));
      }
      return;
    }
    if (usingDemoFallback) respondToInvite(inviteId, status);
  };

  useEffect(() => {
    let cancelled = false;

    async function loadCandidateProfile() {
      setProfileLoadState("loading");
      setProfileLoadMessage(null);

      try {
        const profile = await getCandidateProfile();
        if (cancelled) return;

        setBackendProfile(profile);
        setBackendProfileComplete(profile.profile_complete);
        setProfileLoadState("ready");

        if (profile.profile_complete && !profileComplete) {
          completeProfile();
        }
        const [sessionResult, reportResult, inviteResult, activityResult, embeddingResult] =
          await Promise.allSettled([
            getLatestAssessmentSession(),
            getLatestEvaluationReport(),
            getCandidateInvites(),
            getMyActivity(),
            getCandidateEmbeddingStatus(),
          ]);

        if (cancelled) return;
        if (sessionResult.status === "fulfilled") setBackendSession(sessionResult.value);
        else if (!canUseAssessmentDemoFallback(sessionResult.reason)) {
          setProfileLoadMessage("Profile loaded, but assessment state needs attention.");
        }
        if (reportResult.status === "fulfilled") {
          setBackendReport(reportResult.value);
          if (reportResult.value?.published) publishProfile();
        } else if (!canUseEvaluationDemoFallback(reportResult.reason)) {
          setProfileLoadMessage("Profile loaded, but AI report state needs attention.");
        }
        if (inviteResult.status === "fulfilled") setBackendInvites(inviteResult.value.items);
        else if (!canUseCandidateInvitesDemoFallback(inviteResult.reason)) {
          setProfileLoadMessage("Profile loaded, but recruiter requests could not be loaded.");
        }
        if (activityResult.status === "fulfilled") setBackendActivity(activityResult.value);
        else if (!canUseActivityDemoFallback(activityResult.reason)) {
          setProfileLoadMessage("Profile loaded, but activity feed could not be loaded.");
        }
        if (embeddingResult.status === "fulfilled") setEmbeddingStatus(embeddingResult.value);
        else if (!canUseEmbeddingDemoFallback(embeddingResult.reason)) {
          setProfileLoadMessage("Profile loaded, but search visibility could not be loaded.");
        }
      } catch (error) {
        if (cancelled) return;

        if (isCandidateProfileMissing(error)) {
          setBackendProfileComplete(false);
          setBackendProfile(null);
          setProfileLoadState("missing");
          setProfileLoadMessage("Backend profile not found. Complete onboarding to calibrate your assessment.");
          return;
        }

        if (canUseProfileDemoFallback(error)) {
          setBackendProfileComplete(null);
          setProfileLoadState("fallback");
          setProfileLoadMessage("Backend unavailable. Showing local demo profile state.");
          return;
        }

        setBackendProfileComplete(false);
        setProfileLoadState("error");
        setProfileLoadMessage(profileErrorMessage(error));
      }
    }

    loadCandidateProfile();

    return () => {
      cancelled = true;
    };
  }, [completeProfile, profileComplete, publishProfile]);

  const nextAction: {
    label: string;
    description: string;
    href?: string;
    action?: () => void;
  } = !effectiveProfileComplete
    ? {
        label: "Complete Profile",
        description: "Build your technical DNA so the assessment can calibrate to you.",
        href: "/onboarding",
      }
    : backendSession?.session.status === "in_progress" || backendSession?.session.status === "created"
      ? {
          label: "Continue Assessment",
          description: "Resume your backend assessment session where you left off.",
          href: `/dashboard/student/interview?sessionId=${encodeURIComponent(backendSession.session.id)}`,
        }
    : !effectiveAssessmentComplete
      ? {
          label: "Start AI Assessment",
          description: "Verify your skills and generate evidence recruiters can trust.",
          href: "/dashboard/student/interview/prep",
        }
      : !effectiveReportReviewed
        ? {
            label: "Generate AI Report",
            description: "Turn completed answers into verified score, evidence, and recruiter summary.",
            href: latestSessionId
              ? `/dashboard/student/results?sessionId=${encodeURIComponent(latestSessionId)}`
              : "/dashboard/student/results",
          }
        : !effectiveProfilePublished && backendReport && backendReport.verified_score < PUBLISH_MIN_VERIFIED_SCORE
          ? {
              label: "Retake AI Assessment",
              description: `A verified score of ${PUBLISH_MIN_VERIFIED_SCORE}+ is needed to publish. Your latest report scored ${Math.round(backendReport.verified_score)}.`,
              href: "/dashboard/student/interview/prep",
            }
        : !effectiveProfilePublished
          ? {
              label: "Publish Verified Profile",
              description: "Become discoverable so companies can request interviews with you.",
              href: backendReport
                ? `/dashboard/student/results?sessionId=${encodeURIComponent(backendReport.session_id)}`
                : "/dashboard/student/results",
            }
          : {
              label: "Review Recruiter Requests",
              description: "Companies can now apply to interview you. Accept or decline requests from your inbox.",
              href: "/dashboard/student/requests",
            };

  const checklistItems = [
    {
      label: "Complete profile",
      description: "Tell the AI your target role, stack, and strongest work.",
      complete: effectiveProfileComplete,
    },
    {
      label: "Complete AI assessment",
      description: "Generate verified skill evidence through the adaptive interview.",
      complete: effectiveAssessmentComplete,
    },
    {
      label: "Review verified report",
      description: "Understand your score and how recruiters will read your profile.",
      complete: effectiveReportReviewed,
    },
    {
      label: "Publish profile",
      description: "Make your verified talent profile visible in recruiter discovery.",
      complete: effectiveProfilePublished,
    },
    {
      label: "Respond to recruiter requests",
      description: "Accept or decline company interview requests from the marketplace.",
      complete: answeredInvites.length > 0,
    },
  ];

  const statusLine = effectiveProfilePublished
    ? "Your profile is published and visible to recruiters"
    : "Your profile is not published yet";

  return (
    <main className="mx-auto flex min-h-full w-full max-w-[1200px] flex-col gap-6 px-4 py-8 md:px-8">
      <header>
        <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.01em] text-[var(--color-text-primary)]">Dashboard</h1>
        <p className="mt-2 flex items-center gap-2 text-[14px] text-[var(--color-text-secondary)]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${effectiveProfilePublished ? "bg-[var(--color-verified)]" : "bg-[var(--color-text-muted)]"}`}
            aria-hidden
          />
          {statusLine}
        </p>
      </header>

      {profileLoadMessage ? (
        <div
          className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]"
          role={profileLoadState === "error" ? "alert" : undefined}
          aria-live="polite"
        >
          {profileLoadMessage}
        </div>
      ) : null}

      <section className="flex flex-col gap-5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-6 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-[13px] text-[var(--color-text-muted)]">Next step</div>
          <h2 className="mt-1 text-[20px] font-medium text-[var(--color-text-primary)]">{nextAction.label}</h2>
          <p className="mt-1 max-w-xl text-[14px] leading-6 text-[var(--color-text-secondary)]">
            {profileLoadState === "loading" ? "Checking your saved candidate profile" : nextAction.description}
          </p>
        </div>
        {nextAction.href ? (
          <Link
            href={nextAction.href}
            aria-disabled={profileLoadState === "loading"}
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[var(--color-accent)] px-4 text-[14px] font-medium text-white transition-colors duration-150 hover:bg-[var(--color-accent-hover)] ${
              profileLoadState === "loading" ? "pointer-events-none opacity-70" : ""
            }`}
          >
            {profileLoadState === "loading" ? "Checking Profile" : nextAction.label}
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        ) : (
          <button
            type="button"
            onClick={nextAction.action}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[var(--color-accent)] px-4 text-[14px] font-medium text-white transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
          >
            {nextAction.label}
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Verified score"
          value={scoreMetricValue}
          unit={scoreMetricValue !== "–" ? "/100" : undefined}
          detail={scoreMetricDetail}
        />
        {rank?.published ? (
          <MetricCard
            label={`Rank in ${rank.domain_label}`}
            value={`#${rank.domain_rank}`}
            unit={`of ${rank.domain_total}`}
            detail={`#${rank.global_rank} overall, top ${Math.max(1, Math.round(100 - (rank.percentile ?? 0) + 1))}%`}
          />
        ) : (
          <MetricCard label="Leaderboard rank" value="–" detail="Shown once your profile is published" />
        )}
        <MetricCard
          label="Activity signals"
          value={String(effectiveRecruiterViews)}
          detail={effectiveProfilePublished ? "Views and search matches" : "Publish your profile to collect them"}
        />
        <MetricCard label="Pending requests" value={String(pendingInvites.length)} detail="Interview requests to answer" />
      </section>

      <section className="grid items-start gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <JourneyChecklist title="Marketplace readiness" items={checklistItems} />

        <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[16px] font-medium text-[var(--color-text-primary)]">Profile visibility</h2>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">How discoverable you are to recruiters right now</p>
            </div>
            <MarketplaceStatusBadge status={effectiveProfilePublished ? "published" : "unpublished"} label={effectiveProfilePublished ? "Published" : "Unpublished"} />
          </div>
          <dl className="grid grid-cols-3 divide-x divide-[var(--color-border)] rounded-[10px] border border-[var(--color-border)]">
            <VisibilityStat label="Visibility score" value={backendReport || usingDemoFallback ? `${effectiveVisibilityScore}%` : "–"} />
            <VisibilityStat label="Search index" value={embeddingStatus?.has_embedding ? "Ready" : "Missing"} />
            <VisibilityStat label="Availability" value={toSentence(backendProfile?.availability_status ?? availabilityStatus)} />
          </dl>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Link href="/dashboard/student/visibility" className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border)] px-4 text-[13px] font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]">
              Manage Visibility
            </Link>
            <Link href="/dashboard/student/results" className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border)] px-4 text-[13px] font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]">
              View Report
            </Link>
          </div>
        </div>
      </section>

      <section className="grid items-start gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[16px] font-medium text-[var(--color-text-primary)]">Recruiter requests</h2>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">Companies request interviews after reviewing your evidence</p>
            </div>
            <Link href="/dashboard/student/requests" className="shrink-0 text-[13px] font-medium text-[var(--color-accent-ink)] hover:underline">
              View all
            </Link>
          </div>
          <div className="space-y-3">
            {inviteActionError && <p className="text-[13px] text-rose-600">{inviteActionError}</p>}
            {pendingInvites.slice(0, 2).map((invite) => (
              <article key={invite.id} className="rounded-[10px] border border-[var(--color-border)] p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-[14px] font-medium text-[var(--color-text-primary)]">{"companyName" in invite ? invite.companyName : invite.company}</h3>
                      <MarketplaceStatusBadge status={invite.status} />
                    </div>
                    <p className="mt-0.5 text-[14px] text-[var(--color-text-secondary)]">{"roleTitle" in invite ? invite.roleTitle : invite.role}</p>
                    <p className="mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">{invite.message}</p>
                    <p className="mt-2 font-mono text-[12px] text-[var(--color-text-muted)]">{invite.salaryRange} · {invite.interviewWindow}</p>
                  </div>
                  <div className="flex gap-2 md:w-[120px] md:flex-col">
                    <button onClick={() => void handleDashboardInviteResponse(invite.id, "accepted")} className="h-8 flex-1 rounded-[8px] bg-[var(--color-text-primary)] px-3 text-[13px] font-medium text-[var(--color-bg-primary)] transition-opacity duration-150 hover:opacity-90">
                      Accept
                    </button>
                    <button onClick={() => void handleDashboardInviteResponse(invite.id, "declined")} className="h-8 flex-1 rounded-[8px] border border-[var(--color-border)] px-3 text-[13px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]">
                      Decline
                    </button>
                  </div>
                </div>
              </article>
            ))}
            {pendingInvites.length === 0 && (
              <div className="rounded-[10px] border border-dashed border-[var(--color-border)] px-4 py-6 text-center">
                <p className="text-[14px] font-medium text-[var(--color-text-primary)]">No pending requests</p>
                <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">Requests appear here once a recruiter finds your published profile.</p>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[16px] font-medium text-[var(--color-text-primary)]">Activity</h2>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">Profile views and search matches from recruiters</p>
            </div>
            <Link href="/dashboard/student/activity" className="shrink-0 text-[13px] font-medium text-[var(--color-accent-ink)] hover:underline">
              Open
            </Link>
          </div>
          <ul className="divide-y divide-[var(--color-border)]">
            {dashboardActivity.slice(0, 4).map((event) => {
              const Icon = event.type === "profile_view" ? Eye : event.type === "semantic_match" ? Search : TrendingUp;
              return (
                <li key={event.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-text-muted)]" strokeWidth={1.5} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[14px] font-medium text-[var(--color-text-primary)]">{event.title}</span>
                      <span className="shrink-0 font-mono text-[12px] text-[var(--color-text-muted)]">{event.createdAt}</span>
                    </div>
                    <p className="mt-0.5 text-[13px] leading-5 text-[var(--color-text-secondary)]">{"description" in event ? event.description : event.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          {dashboardActivity.length === 0 && (
            <div className="rounded-[10px] border border-dashed border-[var(--color-border)] px-4 py-6 text-center">
              <p className="text-[14px] font-medium text-[var(--color-text-primary)]">No activity yet</p>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">Publish your verified profile to start collecting recruiter activity.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function toSentence(value: string) {
  const text = value.replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function MetricCard({
  label,
  value,
  unit,
  detail,
}: {
  label: string;
  value: string;
  unit?: string;
  detail: string;
}) {
  return (
    <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
      <div className="text-[13px] text-[var(--color-text-secondary)]">{label}</div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="font-mono text-[28px] font-medium leading-none text-[var(--color-text-primary)]">{value}</span>
        {unit ? <span className="font-mono text-[13px] text-[var(--color-text-muted)]">{unit}</span> : null}
      </div>
      <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">{detail}</p>
    </div>
  );
}

function VisibilityStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-4 py-3">
      <dt className="text-[12px] text-[var(--color-text-muted)]">{label}</dt>
      <dd className="mt-1 text-[16px] font-medium text-[var(--color-text-primary)]">{value}</dd>
    </div>
  );
}
