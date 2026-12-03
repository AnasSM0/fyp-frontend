"use client";

import { useCallback, useEffect, useState } from "react";
import { Columns3, Inbox, Star } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { MarketplaceEmptyState } from "@/components/dashboard/marketplace-empty-state";
import { MarketplaceStatusBadge } from "@/components/dashboard/marketplace-status-badge";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  getCandidateRequests,
  recruiterMarketplaceErrorMessage,
  respondToBid,
  reviewCompany,
} from "@/lib/api/recruiter-marketplace-service";
import { CandidateRequestItem, CompanyReputation, InviteStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const TABS: { label: string; status: InviteStatus }[] = [
  { label: "Pending", status: "pending" },
  { label: "Accepted", status: "accepted" },
  { label: "Declined", status: "declined" },
  { label: "Withdrawn", status: "withdrawn" },
];

function formatSalary(bid: CandidateRequestItem): string {
  if (bid.salary_range) return `${bid.salary_range} / month`;
  return "Not specified";
}

function reputationLine(reputation: CompanyReputation | null | undefined): string {
  if (!reputation) return "No history yet";
  const parts = [];
  if (reputation.average_rating !== null) parts.push(`★ ${reputation.average_rating.toFixed(1)} (${reputation.review_count})`);
  if (reputation.response_rate !== null) parts.push(`${Math.round(reputation.response_rate)}% follow-up rate`);
  if (reputation.median_response_hours !== null) parts.push(`replies in ~${Math.round(reputation.median_response_hours)}h`);
  return parts.length ? parts.join(" · ") : "New on HirdUp";
}

export default function StudentRequestsPage() {
  const [activeStatus, setActiveStatus] = useState<InviteStatus>("pending");
  const [requests, setRequests] = useState<CandidateRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [comparing, setComparing] = useState(false);
  const filtered = requests.filter((invite) => invite.status === activeStatus);
  const pending = requests.filter((invite) => invite.status === "pending");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRequests((await getCandidateRequests()).items);
    } catch (requestError) {
      setError(recruiterMarketplaceErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (invite: CandidateRequestItem, status: "accepted" | "declined") => {
    setBusyId(invite.id);
    setError(null);
    try {
      const updated = await respondToBid(invite.id, status, replies[invite.id]);
      setRequests((current) => current.map((item) => (item.id === invite.id ? updated : item)));
    } catch (requestError) {
      setError(recruiterMarketplaceErrorMessage(requestError));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1080px] flex-col gap-6 px-4 py-8 md:px-8 md:py-10">
      <div>
        <Breadcrumbs backHref="/dashboard/student" items={[{ label: "Dashboard", href: "/dashboard/student" }, { label: "Interview bids" }]} />
        <PageTitle
          title="Interview bids"
          description="Compare salary, perks and each company's track record, then accept or decline."
          actions={
            <>
              {pending.length > 1 && (
                <Button variant="secondary" onClick={() => setComparing((value) => !value)}>
                  <Columns3 className="h-4 w-4" strokeWidth={1.75} />
                  {comparing ? "Hide comparison" : `Compare ${pending.length} bids`}
                </Button>
              )}
              <Button href="/dashboard/student/visibility" variant="secondary">
                Visibility
              </Button>
            </>
          }
        />
      </div>

      {comparing && pending.length > 1 && <CompareTable bids={pending} />}

      <SegmentedControl<InviteStatus>
        ariaLabel="Filter bids by status"
        value={activeStatus}
        onChange={setActiveStatus}
        options={TABS.map((tab) => ({
          value: tab.status,
          label: `${tab.label} (${requests.filter((invite) => invite.status === tab.status).length})`,
        }))}
      />

      {error && <div role="alert" className="rounded-control bg-rose-500/10 px-4 py-3 text-[14px] text-rose-700 dark:text-rose-300">{error}</div>}

      <section className="space-y-4">
        {loading && <div className="rounded-card bg-[var(--color-bg-secondary)] p-6 text-[15px] text-[var(--color-text-secondary)]">Loading bids...</div>}
        {!loading && filtered.map((invite) => (
          <article key={invite.id} className="rounded-card bg-[var(--color-card)] p-5 shadow-[inset_0_0_0_1px_var(--color-border-subtle)] md:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="text-title text-[var(--color-text-primary)]">{invite.company.company_name || "Company"}</h2>
                  <MarketplaceStatusBadge status={invite.status} />
                </div>
                <p className="mt-1 text-[15px] text-[var(--color-text-primary)]">{invite.role_title} · {invite.company.industry || "Software"}</p>
                <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">{reputationLine(invite.company_reputation)}</p>
                <p className="mt-3 max-w-3xl text-[15px] leading-6 text-[var(--color-text-secondary)]">{invite.message}</p>
                <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Info label="Salary" value={formatSalary(invite)} />
                  <Info label="Mode" value={invite.interview_mode || "interview"} />
                  <Info label="When" value={invite.interview_window || "To be agreed"} />
                  <Info label="Received" value={new Date(invite.created_at).toLocaleDateString()} />
                </dl>
                {!!invite.perks?.length && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {invite.perks.map((perk) => (
                      <span key={perk} className="rounded-full bg-[var(--color-bg-secondary)] px-3 py-1 text-[13px] text-[var(--color-text-primary)]">{perk}</span>
                    ))}
                  </div>
                )}
                {invite.interview_confirmed_at && (
                  <p className="mt-3 text-[14px] font-medium text-[var(--color-verified)]">The company confirmed your interview.</p>
                )}
              </div>

              <div className="space-y-2 lg:w-[260px]">
                {invite.status === "pending" && (
                  <>
                    <textarea
                      value={replies[invite.id] ?? ""}
                      onChange={(event) => setReplies((current) => ({ ...current, [invite.id]: event.target.value }))}
                      placeholder="Optional message to the company"
                      aria-label="Message to the company"
                      rows={2}
                      className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
                    />
                    <div className="flex gap-2">
                      <button type="button" disabled={busyId === invite.id} onClick={() => void decide(invite, "accepted")} className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-full bg-[var(--color-accent)] px-3 text-[15px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97] disabled:opacity-60">
                        Accept
                      </button>
                      <button type="button" disabled={busyId === invite.id} onClick={() => void decide(invite, "declined")} className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-full bg-[var(--color-bg-secondary)] px-3 text-[15px] font-medium text-[var(--color-text-primary)] transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97] disabled:opacity-60">
                        Decline
                      </button>
                    </div>
                  </>
                )}
                {invite.status !== "pending" && invite.response_message && (
                  <div className="rounded-[12px] bg-[var(--color-bg-secondary)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]">Your reply: {invite.response_message}</div>
                )}
                {invite.can_review && <ReviewForm inviteId={invite.id} onDone={load} />}
                {invite.my_review && (
                  <div className="rounded-[12px] bg-[var(--color-bg-secondary)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]">
                    You rated this company {invite.my_review.rating}/5.
                  </div>
                )}
              </div>
            </div>
          </article>
        ))}

        {!loading && filtered.length === 0 && (
          <MarketplaceEmptyState icon={Inbox} title={`No ${activeStatus} bids`} description="Bids appear here as companies discover your verified profile." actionHref="/dashboard/student/visibility" actionLabel="Check visibility" />
        )}
      </section>
    </div>
  );
}

function CompareTable({ bids }: { bids: CandidateRequestItem[] }) {
  const sorted = [...bids].sort((a, b) => (b.salary_max ?? b.salary_min ?? 0) - (a.salary_max ?? a.salary_min ?? 0));
  const rows: { label: string; value: (bid: CandidateRequestItem) => string }[] = [
    { label: "Role", value: (bid) => bid.role_title },
    { label: "Salary / month", value: (bid) => bid.salary_range ?? "Not specified" },
    { label: "Perks", value: (bid) => (bid.perks?.length ? bid.perks.join(", ") : "None listed") },
    { label: "Mode", value: (bid) => bid.interview_mode ?? "interview" },
    { label: "When", value: (bid) => bid.interview_window ?? "To be agreed" },
    { label: "Rating", value: (bid) => (bid.company_reputation?.average_rating != null ? `★ ${bid.company_reputation.average_rating.toFixed(1)} (${bid.company_reputation.review_count})` : "No reviews") },
    { label: "Follow-up rate", value: (bid) => (bid.company_reputation?.response_rate != null ? `${Math.round(bid.company_reputation.response_rate)}%` : "No history") },
  ];
  return (
    <section className="overflow-x-auto rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-[var(--color-border-subtle)]">
            <th className="p-4 text-[13px] font-normal text-[var(--color-text-secondary)]">Compare</th>
            {sorted.map((bid) => (
              <th key={bid.id} className="p-4 text-[15px] font-semibold text-[var(--color-text-primary)]">{bid.company.company_name || "Company"}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-[var(--color-border-subtle)] last:border-0">
              <td className="p-4 text-[13px] text-[var(--color-text-secondary)]">{row.label}</td>
              {sorted.map((bid) => (
                <td key={bid.id} className="p-4 text-[14px] tabular-nums text-[var(--color-text-primary)]">{row.value(bid)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ReviewForm({ inviteId, onDone }: { inviteId: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const submit = async () => {
    if (!rating) return;
    setBusy(true);
    try {
      await reviewCompany(inviteId, rating, comment);
      onDone();
    } catch (error) {
      setMessage(recruiterMarketplaceErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-[14px] bg-[var(--color-bg-secondary)] p-4">
      <div className="mb-2 text-[14px] font-medium text-[var(--color-text-primary)]">Rate this company</div>
      <div className="mb-2 flex gap-1">
        {[1, 2, 3, 4, 5].map((value) => (
          <button key={value} type="button" aria-label={`${value} stars`} onClick={() => setRating(value)}>
            <Star className={cn("h-5 w-5", value <= rating ? "fill-amber-400 text-amber-400" : "text-[var(--color-text-muted)]")} />
          </button>
        ))}
      </div>
      <input value={comment} onChange={(event) => setComment(event.target.value)} aria-label="Review comment" placeholder="Optional comment" className="mb-2 w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]" />
      <button type="button" disabled={!rating || busy} onClick={() => void submit()} className="h-9 w-full rounded-full bg-[var(--color-accent)] px-3 text-[14px] font-medium text-white transition-transform active:scale-[0.97] disabled:opacity-50">
        Submit review
      </button>
      {message && <p className="mt-1 text-[13px] text-rose-600 dark:text-rose-400">{message}</p>}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] bg-[var(--color-bg-secondary)] px-3 py-2.5">
      <dt className="text-[12px] text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="mt-0.5 text-[14px] font-medium tabular-nums text-[var(--color-text-primary)]">{value}</dd>
    </div>
  );
}
