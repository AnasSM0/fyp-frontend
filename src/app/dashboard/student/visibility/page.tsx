"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { AnonymityToggle } from "@/components/dashboard/anonymity-toggle";
import { MarketplaceStatusBadge } from "@/components/dashboard/marketplace-status-badge";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { RecruiterSwitch } from "@/components/booth/recruiter-switch";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { useAutoPublishPoll } from "@/lib/booth/use-auto-publish-poll";
import {
  canUseEmbeddingDemoFallback,
  embeddingErrorMessage,
  getCandidateEmbeddingStatus,
  rebuildMyCandidateEmbedding,
} from "@/lib/api/embedding-service";
import {
  canUseEvaluationDemoFallback,
  evaluationErrorMessage,
  getLatestEvaluationReport,
  publishEvaluationReport,
} from "@/lib/api/evaluation-service";
import { CandidateEmbeddingStatus, EvaluationReportDetail } from "@/lib/api/types";
import { visibilityScoreFromReport } from "@/lib/report-display-adapter";
import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";
import {
  canUseCandidateInvitesDemoFallback,
  getCandidateInvites,
} from "@/lib/api/invite-service";
import { CandidateInvite } from "@/lib/api/types";
import type { CandidateAvailabilityStatus } from "@/lib/api/types";
import { getCandidateProfile, profileErrorMessage, updateCandidateProfile } from "@/lib/api/profile-service";

type VisibilityLoadState = "loading" | "ready" | "fallback" | "error";
type VisibilityActionState = "idle" | "publishing" | "rebuilding";

export default function StudentVisibilityPage() {
  const {
    profilePublished,
    assessmentComplete,
    visibilityScore,
    recruiterViews,
    availabilityStatus,
    invites,
    publishProfile,
    setAvailabilityStatus,
  } = useMarketplaceStore();
  const [backendReport, setBackendReport] = useState<EvaluationReportDetail | null>(null);
  const [embeddingStatus, setEmbeddingStatus] = useState<CandidateEmbeddingStatus | null>(null);
  const [backendInvites, setBackendInvites] = useState<CandidateInvite[] | null>(null);
  const [loadState, setLoadState] = useState<VisibilityLoadState>("loading");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionState, setActionState] = useState<VisibilityActionState>("idle");
  const [savedAvailability, setSavedAvailability] = useState<CandidateAvailabilityStatus | null>(null);
  const boothVisit = useBoothVisit();
  const shownAvailability = savedAvailability ?? availabilityStatus;

  useEffect(() => {
    let cancelled = false;
    getCandidateProfile()
      .then((profile) => {
        if (!cancelled && profile?.availability_status) setSavedAvailability(profile.availability_status);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Recruiters read availability from the saved profile, so save it, not only the local store.
  const changeAvailability = async (next: "open" | "interviewing" | "paused") => {
    setAvailabilityStatus(next);
    if (usingDemoFallback) return;
    const previous = savedAvailability;
    setSavedAvailability(next);
    try {
      const profile = await updateCandidateProfile({ availability_status: next });
      setSavedAvailability(profile.availability_status);
    } catch (error) {
      setSavedAvailability(previous);
      setStatusMessage(profileErrorMessage(error));
    }
  };

  const usingDemoFallback = loadState === "fallback";
  const pendingCount = backendInvites
    ? backendInvites.filter((invite) => invite.status === "pending").length
    : usingDemoFallback
      ? invites.filter((invite) => invite.status === "pending").length
      : 0;
  const backendPublished =
    backendReport?.published ?? (embeddingStatus ? Boolean(embeddingStatus.latest_published_report_id && embeddingStatus.profile_visible) : null);
  const effectiveProfilePublished = backendPublished ?? (usingDemoFallback ? profilePublished : false);
  const effectiveVisibilityScore = backendReport
    ? visibilityScoreFromReport(backendReport, 0)
    : usingDemoFallback
      ? visibilityScore
      : 0;
  const verifiedScore = backendReport ? Math.round(backendReport.verified_score) : null;
  const meetsPublishThreshold = backendReport
    ? backendReport.verified_score >= PUBLISH_MIN_VERIFIED_SCORE
    : usingDemoFallback;
  const recruiterViewValue = usingDemoFallback ? String(recruiterViews) : "--";
  const embeddingReady = Boolean(embeddingStatus?.has_embedding);
  const canRebuildEmbedding = Boolean(
    embeddingStatus?.profile_visible && embeddingStatus.latest_published_report_id && actionState === "idle"
  );
  const visibilityDebugMetadata = {
    report: backendReport
      ? {
          id: backendReport.id,
          published: backendReport.published,
          verified_score: backendReport.verified_score,
          provider_metadata: backendReport.report_json.provider_metadata,
          rubric_retrieval_summary: backendReport.report_json.rubric_retrieval_summary,
          rubric_document_ids_used: backendReport.report_json.rubric_document_ids_used,
        }
      : null,
    embedding_status: embeddingStatus
      ? {
          profile_exists: embeddingStatus.profile_exists,
          profile_visible: embeddingStatus.profile_visible,
          latest_published_report_id: embeddingStatus.latest_published_report_id,
          has_embedding: embeddingStatus.has_embedding,
          embedding_provider: embeddingStatus.embedding?.embedding_provider,
          embedding_model: embeddingStatus.embedding?.embedding_model,
          embedding_dimensions: embeddingStatus.embedding?.embedding_dimensions,
          fallback_used: embeddingStatus.embedding?.fallback_used,
          metadata: embeddingStatus.embedding?.metadata_json,
        }
      : null,
  };

  useEffect(() => {
    let cancelled = false;

    async function loadBackendVisibility() {
      setLoadState("loading");
      setStatusMessage(null);

      try {
        const [report, status] = await Promise.all([
          getLatestEvaluationReport(),
          getCandidateEmbeddingStatus(),
        ]);
        if (cancelled) return;
        setBackendReport(report);
        setEmbeddingStatus(status);
        setLoadState("ready");
        if (report?.published) publishProfile();
        if (!report) {
          setStatusMessage("No backend report is published yet. Complete results review before recruiter discovery.");
        }
        try {
          const inviteResponse = await getCandidateInvites();
          if (!cancelled) setBackendInvites(inviteResponse.items);
        } catch (error) {
          if (!canUseCandidateInvitesDemoFallback(error)) {
            setStatusMessage("Visibility loaded, but recruiter requests could not be refreshed.");
          }
        }
      } catch (error) {
        if (cancelled) return;
        if (canUseEvaluationDemoFallback(error) || canUseEmbeddingDemoFallback(error)) {
          setLoadState("fallback");
          setStatusMessage("Backend unavailable. Demo fallback mode is showing local visibility state.");
          return;
        }
        setLoadState("error");
        setStatusMessage(evaluationErrorMessage(error) || embeddingErrorMessage(error));
      }
    }

    loadBackendVisibility();

    return () => {
      cancelled = true;
    };
  }, [publishProfile]);

  const refreshEmbeddingStatus = async () => {
    const status = await getCandidateEmbeddingStatus();
    setEmbeddingStatus(status);
    return status;
  };

  // Booth quick path: the automatic publish can lag the report; same wait as the results page.
  const awaitingAutoPublish =
    boothVisit?.path === "quick" && loadState === "ready" && backendReport !== null && !backendReport.published;
  const autoPublishExpired = useAutoPublishPoll(awaitingAutoPublish, (latest) => {
    setBackendReport(latest);
    publishProfile();
    void refreshEmbeddingStatus().catch(() => null);
  });

  /** Resolves true when the profile ended up published. */
  const handlePublishVisibility = async (): Promise<boolean> => {
    if (actionState !== "idle") return false;

    if (!backendReport) {
      if (usingDemoFallback) {
        publishProfile();
        setStatusMessage("Demo fallback profile published locally because the backend is unavailable.");
        return true;
      }
      setStatusMessage("Complete assessment before publishing. No backend report is available yet.");
      return false;
    }

    setActionState("publishing");
    setStatusMessage(null);
    try {
      const response = await publishEvaluationReport(backendReport.id);
      setBackendReport(response.report);
      publishProfile();
      await refreshEmbeddingStatus().catch(() => null);
      setStatusMessage("Verified profile published. Recruiters can discover this backend report.");
      return true;
    } catch (error) {
      if (canUseEvaluationDemoFallback(error)) {
        publishProfile();
        setStatusMessage("Backend unavailable. Demo fallback publish state saved locally.");
        return true;
      }
      setStatusMessage(evaluationErrorMessage(error));
      return false;
    } finally {
      setActionState("idle");
    }
  };

  const handleRebuildEmbedding = async () => {
    if (!canRebuildEmbedding || actionState !== "idle") return;

    setActionState("rebuilding");
    setStatusMessage(null);
    try {
      const response = await rebuildMyCandidateEmbedding();
      setEmbeddingStatus({
        profile_exists: true,
        profile_visible: true,
        latest_published_report_id: response.embedding.report_id,
        has_embedding: true,
        embedding: response.embedding,
      });
      setStatusMessage(
        `Discovery profile rebuilt with ${response.provider_metadata.provider}/${response.provider_metadata.model}.`
      );
    } catch (error) {
      if (canUseEmbeddingDemoFallback(error)) {
        setStatusMessage("Embedding backend unavailable. Demo fallback visibility remains local only.");
      } else {
        setStatusMessage(embeddingErrorMessage(error));
      }
    } finally {
      setActionState("idle");
    }
  };

  const rowButton =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-medium transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-8 px-4 py-8 md:px-8 md:py-10">
      <div>
        <Breadcrumbs
          backHref="/dashboard/student"
          items={[
            { label: "Dashboard", href: "/dashboard/student" },
            { label: "Profile visibility" },
          ]}
        />
        <PageTitle
          title="Profile visibility"
          description="Control how recruiters discover you: your published report, your name, and whether you are open to requests."
          actions={
            <MarketplaceStatusBadge
              status={effectiveProfilePublished ? "published" : "unpublished"}
              label={effectiveProfilePublished ? "Published" : "Unpublished"}
            />
          }
        />
      </div>

      <RecruiterSwitch
        report={loadState === "loading" || loadState === "error" ? null : { published: effectiveProfilePublished }}
        publish={handlePublishVisibility}
        publishStalled={autoPublishExpired}
      />

      {statusMessage && (
        <div
          role={loadState === "error" ? "alert" : undefined}
          className={
            loadState === "error"
              ? "rounded-control bg-rose-500/10 px-4 py-3 text-[14px] text-rose-700 dark:text-rose-300"
              : "rounded-control bg-[var(--color-bg-secondary)] px-4 py-3 text-[14px] text-[var(--color-text-secondary)]"
          }
        >
          {statusMessage}
        </div>
      )}

      <section>
        <h2 className="mb-2 px-1 text-[13px] text-[var(--color-text-secondary)]">Discovery</h2>
        <Card padding="md" className="!p-0">
          <dl className="divide-y divide-[var(--color-border-subtle)]">
            <SettingRow label="Published state" value={effectiveProfilePublished ? "Live" : "Hidden"} detail={effectiveProfilePublished ? "Recruiters can request you" : "Publish from your results"} />
            <SettingRow label="Verified score" value={verifiedScore === null ? "–" : `${verifiedScore}`} detail={backendReport ? "From your latest report" : usingDemoFallback ? "Demo fallback mode" : "No report yet"} />
            <SettingRow label="Visibility score" value={backendReport || usingDemoFallback ? `${effectiveVisibilityScore}%` : "–"} detail={backendReport ? "Discovery readiness" : usingDemoFallback && assessmentComplete ? "Demo fallback readiness" : "Assessment needed"} />
            <SettingRow label="Recruiter views" value={recruiterViewValue} detail={usingDemoFallback ? "Demo fallback signals" : "Shown on the Activity page"} />
            <SettingRow label="Search index" value={embeddingReady ? "Ready" : "Missing"} detail={embeddingStatus?.embedding ? `${embeddingStatus.embedding.embedding_provider}/${embeddingStatus.embedding.embedding_model} (${embeddingStatus.embedding.embedding_dimensions}d)` : "Publish or rebuild"} />
            <SettingRow label="Pending requests" value={String(pendingCount)} detail="Companies asking to interview you" />
          </dl>
        </Card>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-[13px] text-[var(--color-text-secondary)]">Privacy</h2>
        <AnonymityToggle />
      </section>

      <section>
        <h2 className="mb-2 px-1 text-[13px] text-[var(--color-text-secondary)]">Availability</h2>
        <Card>
          <p className="text-[15px] text-[var(--color-text-secondary)]">Tells recruiters whether to request an interview now.</p>
          <div className="mt-4">
            <SegmentedControl<"open" | "interviewing" | "paused">
              ariaLabel="Availability"
              value={shownAvailability as "open" | "interviewing" | "paused"}
              onChange={(next) => void changeAvailability(next)}
              options={[
                { value: "open", label: "Open" },
                { value: "interviewing", label: "Interviewing" },
                { value: "paused", label: "Paused" },
              ]}
            />
          </div>
        </Card>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-[13px] text-[var(--color-text-secondary)]">Recruiter view</h2>
        <Card>
          <p className="text-[15px] leading-6 text-[var(--color-text-primary)]">
            {loadState === "loading"
              ? "Checking your visibility"
              : embeddingReady
                ? "Your profile is indexed for semantic search."
                : effectiveProfilePublished
                  ? "Your profile is published. Rebuild discovery data if the search index is missing."
                  : "Publish your verified report so recruiters can find you."}
          </p>
          <p className="mt-1 text-[14px] text-[var(--color-text-secondary)]">
            Recruiters see your verified score, skill evidence and feedback, and whether you are open to requests.
          </p>
          {!effectiveProfilePublished && backendReport && !meetsPublishThreshold && (
            <p className="mt-4 rounded-control bg-[var(--color-bg-secondary)] px-4 py-3 text-[14px] text-[var(--color-text-secondary)]">
              A verified score of {PUBLISH_MIN_VERIFIED_SCORE} or more is needed to publish. Your latest report scored {verifiedScore}. Retake
              the assessment to improve it.
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {!effectiveProfilePublished && (backendReport || usingDemoFallback) && meetsPublishThreshold && (
              <button
                onClick={() => void handlePublishVisibility()}
                disabled={actionState !== "idle" || loadState === "loading" || loadState === "error"}
                className={`${rowButton} bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]`}
              >
                {actionState === "publishing" ? "Publishing..." : "Publish Verified Profile"}
              </button>
            )}
            {!effectiveProfilePublished && !backendReport && loadState === "ready" && (
              <Link href="/dashboard/student/results" className={`${rowButton} bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]`}>
                View AI Results to Publish
              </Link>
            )}
            {effectiveProfilePublished && !embeddingReady && (
              <button
                onClick={handleRebuildEmbedding}
                disabled={!canRebuildEmbedding || actionState !== "idle"}
                className={`${rowButton} bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]`}
              >
                {actionState === "rebuilding" ? "Rebuilding..." : "Rebuild Discovery Profile"}
              </button>
            )}
            {usingDemoFallback ? (
              <Link href="/dashboard/company/candidate?candidateId=candidate-alex-chen" className={`${rowButton} bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]`}>
                Preview Demo Recruiter View
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </Link>
            ) : (
              <Link href="/dashboard/student/requests" className={`${rowButton} bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]`}>
                View Recruiter Requests
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </Link>
            )}
          </div>
        </Card>
      </section>

      <RagDebugPanel
        title="Visibility And Embedding"
        summary="Published report, provider, rubric, and search embedding metadata."
        metadata={visibilityDebugMetadata}
      />
    </div>
  );
}

function SettingRow({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
      <div className="min-w-0">
        <dt className="text-[15px] text-[var(--color-text-primary)]">{label}</dt>
        <p className="truncate text-[13px] text-[var(--color-text-secondary)]">{detail}</p>
      </div>
      <dd className="shrink-0 text-[17px] font-semibold tabular-nums text-[var(--color-text-primary)]">{value}</dd>
    </div>
  );
}
