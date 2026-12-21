"use client";

import Link from "next/link";
import { useState } from "react";
import { Bookmark, CalendarPlus, CheckCircle2, ChevronRight, EyeOff, X } from "lucide-react";
import {
  getRecruiterCandidate,
  removeRecruiterShortlist,
  shortlistRecruiterCandidate,
  recruiterMarketplaceErrorMessage,
} from "@/lib/api/recruiter-marketplace-service";
import { RecruiterCandidateSearchItem } from "@/lib/api/types";
import { InviteComposer } from "./invite-composer";
import { MarketplaceStatusBadge } from "./marketplace-status-badge";
import { OfflineGradingMarker } from "./offline-grading-marker";
import { SampleBadge } from "./sample-badge";
import { candidateInitials, isAnonymousAlias, uniqueTags } from "@/lib/utils";

export function CandidateSummaryCard({
  candidate,
  compact = false,
}: {
  candidate: RecruiterCandidateSearchItem;
  compact?: boolean;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [sentInviteId, setSentInviteId] = useState<string | null>(null);
  const [saved, setSaved] = useState(candidate.is_shortlisted);
  const [hasInvite, setHasInvite] = useState(candidate.has_active_invite);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const invited = Boolean(hasInvite || sentInviteId);
  // An invite reveals an anonymous candidate's name to this recruiter.
  const [revealedName, setRevealedName] = useState<string | null>(null);
  const displayName = revealedName || candidate.full_name || "Candidate";
  const isAnonymous = isAnonymousAlias(displayName);
  const initials = candidateInitials(displayName);
  const assessmentLabel = toSentence(candidate.assessment_status || "unknown");

  const toggleShortlist = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (saved) {
        await removeRecruiterShortlist(candidate.candidate_id);
        setSaved(false);
      } else {
        await shortlistRecruiterCandidate(candidate.candidate_id);
        setSaved(true);
      }
    } catch (error) {
      setMessage(recruiterMarketplaceErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5 transition-colors duration-150 hover:border-[var(--color-text-muted)]/40">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 gap-4">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-bg-subtle)] text-[14px] font-medium text-[var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border)]"
            aria-hidden
          >
            {isAnonymous || !initials ? <EyeOff className="h-4 w-4 text-[var(--color-text-muted)]" strokeWidth={1.5} /> : initials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-[16px] font-medium text-[var(--color-text-primary)]">{displayName}</h2>
              <MarketplaceStatusBadge status={candidate.profile_status} label={candidate.profile_status} />
              {saved && <MarketplaceStatusBadge status="saved" label="Shortlisted" />}
              {invited && <MarketplaceStatusBadge status="pending" label="Invite sent" />}
              {candidate.is_you && (
                <span className="rounded-full bg-[var(--color-accent)] px-3 py-1 text-[14px] font-medium text-white">This is you</span>
              )}
              {candidate.is_sample && <SampleBadge />}
              {candidate.graded_offline && <OfflineGradingMarker />}
            </div>
            {candidate.booth_note && (
              <p className="mt-1 text-[13px] text-[var(--color-warning)]">{candidate.booth_note}</p>
            )}
            <p className="mt-0.5 text-[14px] text-[var(--color-text-secondary)]">
              {candidate.target_role || "Target role"} · {candidate.location || candidate.university || "Location not listed"}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {uniqueTags(candidate.skills, candidate.tech_stack).slice(0, compact ? 3 : 5).map((skill) => (
                <span
                  key={skill}
                  className="rounded-[6px] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[12px] text-[var(--color-text-secondary)]"
                >
                  {skill}
                </span>
              ))}
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-3 divide-x divide-[var(--color-border)] rounded-[10px] border border-[var(--color-border)] lg:w-[300px]">
          <div className="px-3 py-2.5">
            <dt className="text-[12px] text-[var(--color-text-muted)]">Score</dt>
            <dd className="mt-0.5 font-mono text-[18px] font-medium text-[var(--color-text-primary)]">{Math.round(candidate.verified_score ?? 0)}</dd>
          </div>
          <div className="px-3 py-2.5">
            <dt className="text-[12px] text-[var(--color-text-muted)]">Match</dt>
            <dd className="mt-0.5 font-mono text-[18px] font-medium text-[var(--color-text-primary)]">{Math.round(candidate.semantic_match_percent)}%</dd>
          </div>
          <div className="px-3 py-2.5">
            <dt className="text-[12px] text-[var(--color-text-muted)]">Assessment</dt>
            <dd className="mt-1 truncate text-[13px] font-medium text-[var(--color-text-primary)]">{assessmentLabel}</dd>
          </div>
        </dl>
      </div>

      {!compact && (
        <div className="mt-4 border-t border-[var(--color-border)] pt-4">
          <div className="mb-1 text-[13px] text-[var(--color-text-muted)]">Why this match</div>
          <p className="text-[14px] leading-6 text-[var(--color-text-primary)]">{candidate.match_explanation}</p>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggleShortlist()}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border)] px-3.5 text-[13px] font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
        >
          {saved ? <X className="h-4 w-4" strokeWidth={1.5} /> : <Bookmark className="h-4 w-4" strokeWidth={1.5} />}
          {saved ? "Remove Shortlist" : "Shortlist"}
        </button>
        <button
          type="button"
          disabled={invited}
          onClick={() => setInviteOpen(true)}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] bg-[var(--color-accent)] px-3.5 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {invited ? <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} /> : <CalendarPlus className="h-4 w-4" strokeWidth={1.5} />}
          {invited ? "Invite Sent" : "Invite"}
        </button>
        <Link
          href={`/dashboard/company/candidate?candidateId=${candidate.candidate_id}`}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border)] px-3.5 text-[13px] font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
        >
          Open Profile
          <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
        </Link>
      </div>

      {sentInviteId && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-verified-light)] px-4 py-3 text-[13px] text-[var(--color-verified)]">
          <span>Interview request sent. Waiting for the candidate to respond.</span>
          <Link href="/dashboard/company/offers" className="underline underline-offset-4">
            View in Requests
          </Link>
        </div>
      )}
      {message && (
        <div role="alert" className="mt-4 rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-300">
          {message}
        </div>
      )}

      <InviteComposer
        candidate={candidate}
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onSent={(inviteId) => {
          setSentInviteId(inviteId);
          setHasInvite(true);
          getRecruiterCandidate(candidate.candidate_id)
            .then((profile) => setRevealedName(profile.full_name))
            .catch(() => undefined); // The invite went through; the name shows on the next load.
        }}
      />
    </article>
  );
}

function toSentence(value: string) {
  const text = value.replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
