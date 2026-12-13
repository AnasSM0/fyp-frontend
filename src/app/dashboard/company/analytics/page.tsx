"use client";

import { useEffect, useState } from "react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { getRecruiterAnalytics, recruiterMarketplaceErrorMessage } from "@/lib/api/recruiter-marketplace-service";
import type { RecruiterAnalytics } from "@/lib/api/types";

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
      <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">{label}</p>
      <p className="mt-2 text-[28px] font-bold text-[var(--color-text-primary)]">{value}</p>
      {detail && <p className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{detail}</p>}
    </div>
  );
}

export default function AnalyticsPage() {
  const [data, setData] = useState<RecruiterAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getRecruiterAnalytics()
      .then(setData)
      .catch((requestError) => setError(recruiterMarketplaceErrorMessage(requestError)));
  }, []);

  const pct = (value: number | null | undefined) => (value == null ? "-" : `${Math.round(value)}%`);

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/company" items={[{ label: "Company Dashboard", href: "/dashboard/company" }, { label: "Analytics" }]} />
      <div>
        <h1 className="text-[28px] font-bold text-[var(--color-text-primary)]">Recruiter Analytics</h1>
        <p className="mt-2 text-[15px] text-[var(--color-text-secondary)]">Your hiring activity on HirdUp, computed from your searches, shortlist and bids.</p>
      </div>
      {error && <p className="text-[14px] text-red-600">{error}</p>}
      {!data && !error && <p className="text-[14px] text-[var(--color-text-muted)]">Loading…</p>}
      {data && (
        <>
          <section className="grid gap-4 md:grid-cols-4">
            <Stat label="Bids sent" value={String(data.bids_sent)} detail={`${data.bids_by_status.pending} pending`} />
            <Stat label="Acceptance rate" value={pct(data.acceptance_rate)} detail={`${data.bids_by_status.accepted} accepted · ${data.bids_by_status.declined} declined`} />
            <Stat label="Interviews confirmed" value={String(data.interviews_confirmed)} />
            <Stat label="Follow-up rate" value={pct(data.reputation.response_rate)} detail="Accepted bids you confirmed (90 days)" />
          </section>
          <section className="grid gap-4 md:grid-cols-4">
            <Stat label="Searches (30 days)" value={String(data.searches_last_30_days)} />
            <Stat label="Saved searches" value={String(data.saved_searches)} />
            <Stat label="Shortlisted" value={String(data.shortlisted)} detail={data.avg_verified_score_shortlisted != null ? `avg verified score ${Math.round(data.avg_verified_score_shortlisted)}` : undefined} />
            <Stat
              label="Candidate rating"
              value={data.reputation.average_rating != null ? `★ ${data.reputation.average_rating.toFixed(1)}` : "-"}
              detail={`${data.reputation.review_count} review(s)`}
            />
          </section>
          {data.top_search_terms.length > 0 && (
            <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
              <h2 className="mb-3 text-[15px] font-bold text-[var(--color-text-primary)]">What you search for most</h2>
              <div className="flex flex-wrap gap-2">
                {data.top_search_terms.map((term) => (
                  <span key={term} className="rounded-full border border-[var(--color-border)] px-3 py-1 text-[12px] font-bold text-[var(--color-text-secondary)]">{term}</span>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
