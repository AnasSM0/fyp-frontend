"use client";

import { createSavedSearch, deleteSavedSearch, getSavedSearches } from "@/lib/api/recruiter-marketplace-service";
import type { SavedSearch } from "@/lib/api/types";
import { useEffect, useState } from "react";
import { Bookmark, Filter, Search, X } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { CandidateSummaryCard } from "@/components/dashboard/candidate-summary-card";
import { MarketplaceEmptyState } from "@/components/dashboard/marketplace-empty-state";
import {
  recruiterMarketplaceErrorMessage,
  searchRecruiterCandidates,
} from "@/lib/api/recruiter-marketplace-service";
import { RecruiterCandidateSearchItem, RecruiterCandidateSearchResponse } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const FILTERS = ["FastAPI", "RAG", "React", "TypeScript", "PostgreSQL", "Docker", "Python"];
const SUGGESTIONS = [
  "AI ML FastAPI RAG",
  "Backend engineer with FastAPI and PostgreSQL",
  "Full stack developer with React and APIs",
];

export default function TalentSearchPage() {
  const [query, setQuery] = useState("");
  const [activeFilters, setActiveFilters] = useState<string[]>([]);
  const [sort, setSort] = useState<"match" | "score" | "recent">("match");
  const [minScore, setMinScore] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<RecruiterCandidateSearchItem[]>([]);
  const [responseMeta, setResponseMeta] = useState<RecruiterCandidateSearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    getSavedSearches().then(setSavedSearches).catch(() => setSavedSearches([]));
  }, []);

  const handleSaveSearch = async () => {
    const normalized = query.trim();
    if (!normalized) return;
    try {
      const saved = await createSavedSearch({ name: normalized.slice(0, 60), query: normalized, filters: { skills: activeFilters } });
      setSavedSearches((current) => [saved, ...current]);
      setSaveNotice("Saved. Matching candidates will appear in your dashboard recommendations.");
    } catch (saveError) {
      setSaveNotice(recruiterMarketplaceErrorMessage(saveError));
    }
  };

  const handleDeleteSavedSearch = async (id: string) => {
    await deleteSavedSearch(id).catch(() => undefined);
    setSavedSearches((current) => current.filter((item) => item.id !== id));
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q");
    if (initialQuery) {
      setQuery(initialQuery);
      void handleSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearch = async (nextQuery = query) => {
    const normalized = nextQuery.trim();
    if (!normalized && activeFilters.length === 0 && !minScore) return;
    setQuery(normalized);
    setIsSearching(true);
    setHasSearched(true);
    setError(null);
    try {
      const response = await searchRecruiterCandidates({
        q: normalized || undefined,
        skills: activeFilters,
        minScore: minScore ? Number(minScore) : undefined,
        sort,
        pageSize: 10,
      });
      setResults(response.items);
      setResponseMeta(response);
    } catch (requestError) {
      setResults([]);
      setResponseMeta(null);
      setError(recruiterMarketplaceErrorMessage(requestError));
    } finally {
      setIsSearching(false);
    }
  };

  // Changing a filter or the sort after a search re-runs it, so the list matches the controls.
  useEffect(() => {
    if (hasSearched) void handleSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, activeFilters]);

  const toggleFilter = (filter: string) => {
    setActiveFilters((current) =>
      current.includes(filter) ? current.filter((item) => item !== filter) : [...current, filter]
    );
  };

  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/company" items={[{ label: "Company Dashboard", href: "/dashboard/company" }, { label: "Discover" }]} />

      <section className="mb-6 rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-6">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)] md:text-large-title">Find verified talent</h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-7 text-[var(--color-text-secondary)]">
          Search published candidates with completed assessment reports. Describe the role in plain language. Results are ranked by semantic similarity of verified assessment evidence, with keyword matching only when vectors are unavailable.
        </p>

        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden />
            <input
              type="search"
              name="q"
              aria-label="Describe the candidate"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void handleSearch()}
              placeholder="e.g. AI ML FastAPI RAG"
              className="h-12 w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] pl-12 pr-4 text-[15px] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
            />
          </div>
          <select aria-label="Sort results" name="sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-12 rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 text-[15px] text-[var(--color-text-primary)]">
            <option value="match">Sort: Match</option>
            <option value="score">Sort: Score</option>
            <option value="recent">Sort: Recent</option>
          </select>
          <input
            value={minScore}
            onChange={(event) => setMinScore(event.target.value)}
            inputMode="numeric"
            name="minScore"
            aria-label="Minimum score"
            placeholder="Min score"
            className="h-12 w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 text-[14px] outline-none focus:border-[var(--color-accent)] md:w-28"
          />
          <button type="button" onClick={() => void handleSearch()} className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-accent)] px-6 py-3 text-[14px] font-medium text-white hover:bg-[var(--color-accent-hover)] transition-[transform,background-color] active:scale-[0.97]">
            {isSearching ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden /> : null}
            {isSearching ? "Searching" : "Search"}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveSearch()}
            disabled={!query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-[14px] font-medium text-[var(--color-text-secondary)] disabled:opacity-50 transition-[transform,background-color] active:scale-[0.97]"
          >
            <Bookmark className="h-4 w-4" />
            Save search
          </button>
        </div>
        {saveNotice && <p className="mt-2 text-[12px] font-semibold text-[var(--color-text-secondary)]">{saveNotice}</p>}
        {savedSearches.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold text-[var(--color-text-muted)]">Saved:</span>
            {savedSearches.map((saved) => (
              <span key={saved.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-secondary)] px-3 py-1.5 text-[12px] font-bold text-[var(--color-text-secondary)]">
                <button type="button" onClick={() => void handleSearch(saved.query)} className="hover:text-[var(--color-accent-ink)]">
                  {saved.name}
                </button>
                <button type="button" aria-label={`Delete saved search ${saved.name}`} onClick={() => void handleDeleteSavedSearch(saved.id)}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <div className="mr-1 flex items-center gap-1.5 text-[13px] text-[var(--color-text-secondary)]">
            <Filter className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
            Skills
          </div>
          {FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={activeFilters.includes(filter)}
              onClick={() => toggleFilter(filter)}
              className={cn(
                "h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                activeFilters.includes(filter)
                  ? "bg-[var(--color-text-primary)] text-[var(--color-bg-primary)]"
                  : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
              )}
            >
              {filter}
              {activeFilters.includes(filter) && <X className="ml-1 inline h-3 w-3" aria-hidden />}
            </button>
          ))}
        </div>
      </section>

      {!hasSearched && activeFilters.length === 0 ? (
        <section className="rounded-card border border-dashed border-[var(--color-border)] p-10 text-center">
          <Search className="mx-auto h-8 w-8 text-[var(--color-text-secondary)]" strokeWidth={1.5} />
          <h2 className="mt-4 text-title text-[var(--color-text-primary)]">Start with a marketplace search</h2>
          <p className="mx-auto mt-2 max-w-lg text-[14px] leading-6 text-[var(--color-text-secondary)]">
            Search by role, skills, or project evidence. No static candidate cards are shown here.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((suggestion) => (
              <button key={suggestion} onClick={() => void handleSearch(suggestion)} className="rounded-full bg-[var(--color-bg-secondary)] px-3 py-2 text-[13px] font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent-ink)] transition-[transform,background-color] active:scale-[0.97]">
                {suggestion}
              </button>
            ))}
          </div>
        </section>
      ) : error ? (
        <MarketplaceEmptyState icon={Search} title="Recruiter search unavailable" description={error} />
      ) : results.length > 0 ? (
        <section>
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <div className="text-[13px] text-[var(--color-text-secondary)]">
                {responseMeta?.matching_mode === "vector" ? "Semantic vector match (BERT embeddings + pgvector)" : "Keyword match results"}
              </div>
              <h2 className="mt-1 text-title text-[var(--color-text-primary)]">
                {responseMeta && responseMeta.total > results.length
                  ? `Top ${results.length} of ${responseMeta.total} verified candidates`
                  : `${results.length} verified candidates found`}
              </h2>
            </div>
            <div className="hidden rounded-full bg-[var(--color-accent-light)] px-3 py-1 text-[12px] font-bold text-[var(--color-accent-ink)] sm:block">
              Backend-ranked
            </div>
          </div>
          <div className="space-y-4">
            {results.map((candidate) => (
              <CandidateSummaryCard key={candidate.candidate_id} candidate={candidate} />
            ))}
          </div>
        </section>
      ) : (
        <MarketplaceEmptyState icon={Search} title="No matching verified candidates found." description="Try a broader role description or remove one of the active skill filters." />
      )}
    </main>
  );
}
