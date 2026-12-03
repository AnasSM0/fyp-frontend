"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Briefcase, Check, Columns3, Inbox, Star, X } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { MarketplaceEmptyState } from "@/components/dashboard/marketplace-empty-state";
import { MarketplaceStatusBadge } from "@/components/dashboard/marketplace-status-badge";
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
    <main className="mx-auto min-h-full w-full max-w-[1080px] px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/student" items={[{ label: "Student Dashboard", href: "/dashboard/student" }, { label: "Interview Bids" }]} />

      <section className="mb-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[var(--color-accent-light)] px-3 py-1 text-[11px] font-bold text-[var(--color-accent)]">
              <Briefcase className="h-3.5 w-3.5" />
              Companies bid for you
            </div>
            <h1 className="text-[30px] font-bold text-[var(--color-text-primary)]">Interview Bids</h1>
            <p className="mt-2 max-w-2xl text-[15px] leading-7 text-[var(--color-text-secondary)]">
              Compare salary, perks and each company&apos;s track record, then accept or decline with one click.
            </p>
          </div>
          <div className="flex gap-2">
            {pending.length > 1 && (
              <button
                type="button"
                onClick={() => setComparing((value) => !value)}
                className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--color-border)] px-4 py-3 text-[13px] font-bold text-[var(--color-text-primary)]"
              >
                <Columns3 className="h-4 w-4" /> {comparing ? "Hide comparison" : `Compare ${pending.length} bids`}
              </button>
            )}
            <Link href="/dashboard/student/visibility" className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-[var(--color-accent)] px-4 py-3 text-[13px] font-bold text-white hover:bg-[var(--color-accent-hover)]">
              Visibility
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {comparing && pending.length > 1 && <CompareTable bids={pending} />}

      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const count = requests.filter((invite) => invite.status === tab.status).length;
          return (
            <button key={tab.status} onClick={() => setActiveStatus(tab.status)} className={cn("rounded-full border px-4 py-2 text-[13px] font-bold transition-all", activeStatus === tab.status ? "border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-accent)]" : "border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]")}>
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {error && <div className="mb-4 rounded-[12px] border border-red-500/30 bg-red-500/10 p-4 text-[14px] text-red-600">{error}</div>}

      <section className="space-y-4">
        {loading && <div className="rounded-[16px] border border-[var(--color-border)] bg-[var(--color-card)] p-6 text-[14px] font-semibold text-[var(--color-text-secondary)]">Loading bids...</div>}
        {!loading && filtered.map((invite) => (
          <article key={invite.id} className="rounded-[16px] border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-sm">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[20px] font-bold text-[var(--color-text-primary)]">{invite.company.company_name || "Company"}</h2>
                  <MarketplaceStatusBadge status={invite.status} />
                </div>
                <p className="mt-1 text-[15px] font-semibold text-[var(--color-text-secondary)]">{invite.role_title} · {invite.company.industry || "Software"}</p>
                <p className="mt-1 text-[12px] font-semibold text-[var(--color-text-muted)]">{reputationLine(invite.company_reputation)}</p>
                <p className="mt-3 max-w-3xl text-[14px] leading-7 text-[var(--color-text-secondary)]">{invite.message}</p>
                <div className="mt-4 grid gap-3 text-[13px] sm:grid-cols-4">
                  <Info label="Salary" value={formatSalary(invite)} />
                  <Info label="Mode" value={invite.interview_mode || "interview"} />
                  <Info label="When" value={invite.interview_window || "To be agreed"} />
                  <Info label="Received" value={new Date(invite.created_at).toLocaleDateString()} />
                </div>
                {!!invite.perks?.length && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {invite.perks.map((perk) => (
                      <span key={perk} className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-bold text-emerald-700 dark:text-emerald-300">{perk}</span>
                    ))}
                  </div>
                )}
                {invite.interview_confirmed_at && (
                  <p className="mt-3 text-[13px] font-bold text-emerald-600">The company confirmed your interview.</p>
                )}
              </div>

              <div className="space-y-2 lg:w-[260px]">
                {invite.status === "pending" && (
                  <>
                    <textarea
                      value={replies[invite.id] ?? ""}
                      onChange={(event) => setReplies((current) => ({ ...current, [invite.id]: event.target.value }))}
                      placeholder="Optional message to the company"
                      rows={2}
                      className="w-full rounded-[10px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-2 text-[13px] outline-none focus:border-[var(--color-accent)]"
                    />
                    <div className="flex gap-2">
                      <button type="button" disabled={busyId === invite.id} onClick={() => void decide(invite, "accepted")} className="inline-flex flex-1 items-center justify-center gap-1 rounded-[10px] bg-emerald-600 px-3 py-2.5 text-[13px] font-bold text-white disabled:opacity-60">
                        <Check className="h-4 w-4" /> Accept
                      </button>
                      <button type="button" disabled={busyId === invite.id} onClick={() => void decide(invite, "declined")} className="inline-flex flex-1 items-center justify-center gap-1 rounded-[10px] border border-[var(--color-border)] px-3 py-2.5 text-[13px] font-bold text-[var(--color-text-secondary)] disabled:opacity-60">
                        <X className="h-4 w-4" /> Decline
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
    </main>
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
    <section className="mb-6 overflow-x-auto rounded-[16px] border border-[var(--color-border)] bg-[var(--color-card)]">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-[var(--color-border)]">
            <th className="p-3 text-[11px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">Compare</th>
            {sorted.map((bid) => (
              <th key={bid.id} className="p-3 font-bold text-[var(--color-text-primary)]">{bid.company.company_name || "Company"}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-[var(--color-border)] last:border-0">
              <td className="p-3 text-[12px] font-bold text-[var(--color-text-muted)]">{row.label}</td>
              {sorted.map((bid) => (
                <td key={bid.id} className="p-3 text-[var(--color-text-secondary)]">{row.value(bid)}</td>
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
    <div className="rounded-[12px] border border-[var(--color-border)] p-3">
      <div className="mb-2 text-[12px] font-bold text-[var(--color-text-primary)]">Rate this company</div>
      <div className="mb-2 flex gap-1">
        {[1, 2, 3, 4, 5].map((value) => (
          <button key={value} type="button" aria-label={`${value} stars`} onClick={() => setRating(value)}>
            <Star className={cn("h-5 w-5", value <= rating ? "fill-amber-400 text-amber-400" : "text-[var(--color-text-muted)]")} />
          </button>
        ))}
      </div>
      <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Optional comment" className="mb-2 w-full rounded-[8px] border border-[var(--color-border)] px-2 py-1.5 text-[12px]" />
      <button type="button" disabled={!rating || busy} onClick={() => void submit()} className="w-full rounded-[8px] bg-[var(--color-accent)] px-3 py-2 text-[12px] font-bold text-white disabled:opacity-50">
        Submit review
      </button>
      {message && <p className="mt-1 text-[11px] text-red-600">{message}</p>}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] bg-[var(--color-bg-secondary)] p-3">
      <div className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-1 font-bold text-[var(--color-text-primary)]">{value}</div>
    </div>
  );
}
