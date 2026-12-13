"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { JourneyChecklist } from "@/components/dashboard/journey-checklist";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import {
  getRecruiterDashboardSummary,
  recruiterMarketplaceErrorMessage,
  getRecommendations,
} from "@/lib/api/recruiter-marketplace-service";
import { RecruiterCandidateSearchItem, RecruiterDashboardSummary } from "@/lib/api/types";
import { CandidateSummaryCard } from "@/components/dashboard/candidate-summary-card";

export default function CompanyDashboard() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [summary, setSummary] = useState<RecruiterDashboardSummary | null>(null);
  const [recommended, setRecommended] = useState<RecruiterCandidateSearchItem[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [personalized, setPersonalized] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [summaryResponse, searchResponse] = await Promise.all([
          getRecruiterDashboardSummary(),
          getRecommendations(4),
        ]);
        if (cancelled) return;
        setSummary(summaryResponse);
        setRecommended(searchResponse.items.map((item) => item.candidate));
        setReasons(Object.fromEntries(searchResponse.items.map((item) => [item.candidate.candidate_id, item.reason])));
        setPersonalized(searchResponse.personalized);
      } catch (error) {
        if (!cancelled) setLoadError(recruiterMarketplaceErrorMessage(error));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDiscover = () => {
    const nextQuery = query.trim() || "AI ML FastAPI RAG";
    router.push(`/dashboard/company/search?q=${encodeURIComponent(nextQuery)}`);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-8 md:px-8">
      <PageTitle title="Dashboard" description="Published candidate profiles, ranked by assessment evidence and fit for the role you describe" />

      <section className="rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-5">
        <label htmlFor="ideal-candidate" className="text-[17px] font-semibold text-[var(--color-text-primary)]">
          Describe the candidate you need
        </label>
        <p className="mt-1 text-[14px] text-[var(--color-text-secondary)]">Role, stack and level in plain words. Search matches by meaning, not exact keywords.</p>
        <textarea
          id="ideal-candidate"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) handleDiscover();
          }}
          className="mt-3 min-h-[96px] w-full resize-none rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-3.5 text-[15px] leading-6 text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--color-text-secondary)] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
          placeholder="e.g. AI ML FastAPI RAG"
        />
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="secondary" onClick={() => setQuery("")}>
            Clear
          </Button>
          <Button onClick={handleDiscover}>
            <Search className="h-4 w-4" strokeWidth={1.75} />
            Discover Candidates
          </Button>
        </div>
      </section>

      {loadError && (
        <div role="alert" className="rounded-control bg-rose-500/10 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-300">
          {loadError}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Verified pool" value={summary?.verified_pool_count} detail="Published candidates" />
        <MetricCard label="Shortlisted" value={summary?.shortlisted_count} detail="Saved profiles" />
        <MetricCard label="Pending requests" value={summary?.pending_requests_count} detail="Awaiting a reply" />
        <MetricCard label="Accepted" value={summary?.accepted_requests_count} detail="Candidates who said yes" />
      </section>

      <section className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <JourneyChecklist
          title="Recruiter workflow"
          items={[
            { label: "Search verified candidates", description: "Describe a role and run a search over published profiles.", complete: recommended.length > 0 },
            { label: "Review assessment evidence", description: "Open a profile to read answers, scores and feedback.", complete: false },
            { label: "Shortlist candidates", description: "Save profiles to your shortlist.", complete: Boolean(summary?.shortlisted_count) },
            { label: "Send interview requests", description: "Offer a role, salary range and interview window.", complete: Boolean(summary?.pending_requests_count) },
            { label: "Track responses", description: "See pending, accepted and declined requests.", complete: Boolean(summary?.accepted_requests_count) },
          ]}
        />

        <div>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold text-[var(--color-text-primary)]">Recommended verified talent</h2>
              <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
                {personalized
                  ? "Top matches from your saved searches, hiring preferences and recent searches"
                  : "Top verified candidates. Save a search or set hiring preferences to personalise this list."}
              </p>
            </div>
            <Link href="/dashboard/company/search" className="hidden shrink-0 text-[13px] font-medium text-[var(--color-accent-ink)] hover:underline sm:block">
              Open Discover
            </Link>
          </div>
          <div className="space-y-3">
            {recommended.map((candidate) => (
              <div key={candidate.candidate_id}>
                {reasons[candidate.candidate_id] && (
                  <div className="mb-1.5 text-[12px] text-[var(--color-text-muted)]">{reasons[candidate.candidate_id]}</div>
                )}
                <CandidateSummaryCard candidate={candidate} compact />
              </div>
            ))}
            {!loadError && recommended.length === 0 && (
              <div className="rounded-card border border-dashed border-[var(--color-border)] px-4 py-6 text-center text-[14px] text-[var(--color-text-secondary)]">
                No new verified candidates to recommend right now. Candidates you have already invited or saved are not repeated here.
              </div>
            )}
          </div>
          <Link href="/dashboard/company/search" className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-4 text-[14px] font-medium text-[var(--color-text-primary)] sm:hidden">
            Open Discover
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        </div>
      </section>
    </main>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: number | undefined; detail: string }) {
  return (
    <div className="rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-5">
      <div className="text-[13px] text-[var(--color-text-secondary)]">{label}</div>
      <div className="mt-2 text-[34px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--color-text-primary)]">
        {value === undefined ? "–" : value.toLocaleString("en-US")}
      </div>
      <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">{detail}</p>
    </div>
  );
}
