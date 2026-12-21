"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bookmark, BookmarkCheck, Crown, EyeOff, Loader2, Medal, ShieldCheck, Trophy, Users } from "lucide-react";
import { staggerContainer, staggerItem, fadeUp } from "@/lib/motion";
import { candidateInitials, cn } from "@/lib/utils";
import {
  getLeaderboard,
  recruiterMarketplaceErrorMessage,
  removeRecruiterShortlist,
  shortlistRecruiterCandidate,
} from "@/lib/api/recruiter-marketplace-service";
import type { LeaderboardEntry, LeaderboardResponse } from "@/lib/api/types";
import { OfflineGradingMarker } from "@/components/dashboard/offline-grading-marker";
import { SampleBadge } from "@/components/dashboard/sample-badge";

const PAGE_SIZE = 20;
const DOMAIN_ORDER = ["global", "frontend", "backend", "full_stack", "ai_ml", "database", "general"];
const PODIUM_STYLE = [
  "border-amber-400/40 bg-gradient-to-b from-amber-400/15 to-transparent",
  "border-slate-400/40 bg-gradient-to-b from-slate-400/15 to-transparent",
  "border-orange-500/40 bg-gradient-to-b from-orange-500/15 to-transparent",
];


export default function LeaderboardPage() {
  const [domain, setDomain] = useState("global");
  const [page, setPage] = useState(1);
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (nextDomain: string, nextPage: number) => {
    setState("loading");
    setError(null);
    try {
      setBoard(await getLeaderboard(nextDomain, nextPage, PAGE_SIZE));
      setState("ready");
    } catch (err) {
      setError(recruiterMarketplaceErrorMessage(err));
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load(domain, page);
  }, [domain, page, load]);

  const toggleShortlist = async (entry: LeaderboardEntry) => {
    setBusyId(entry.candidate_id);
    try {
      if (entry.is_shortlisted) await removeRecruiterShortlist(entry.candidate_id);
      else await shortlistRecruiterCandidate(entry.candidate_id);
      setBoard((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.candidate_id === entry.candidate_id ? { ...item, is_shortlisted: !item.is_shortlisted } : item
              ),
            }
          : current
      );
    } catch (err) {
      setError(recruiterMarketplaceErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const items = board?.items ?? [];
  const podium = page === 1 ? items.slice(0, 3) : [];
  const rest = page === 1 ? items.slice(3) : items;
  const totalPages = board ? Math.max(1, Math.ceil(board.total / PAGE_SIZE)) : 1;
  const domains = board?.domains ?? { global: "All roles" };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-8">
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="mb-8">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--color-accent-border)] bg-[var(--color-accent-light)] px-3 py-1 text-[12px] font-bold text-[var(--color-accent)]">
          <Trophy className="h-3.5 w-3.5" /> Verified Talent Rankings
        </div>
        <h1 className="text-[28px] font-bold text-[var(--color-text-primary)] md:text-[34px]">Leaderboard</h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-6 text-[var(--color-text-secondary)]">
          Published candidates ranked by Verified Score (70% AI assessment, 30% GPA, minus integrity penalty). Ranks update
          as soon as a candidate retakes the assessment or their score changes.
        </p>
      </motion.div>

      <div className="mb-8 flex flex-wrap gap-2">
        {DOMAIN_ORDER.filter((key) => key in domains || key === "global").map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setDomain(key);
              setPage(1);
            }}
            className={cn(
              "rounded-full border px-4 py-2 text-[13px] font-bold transition-colors",
              domain === key
                ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            )}
          >
            {key === "global" ? "Global" : domains[key] ?? key}
          </button>
        ))}
      </div>

      {error && <div className="mb-6 rounded-[12px] border border-red-500/30 bg-red-500/10 p-4 text-[14px] text-red-600">{error}</div>}

      {state === "loading" && (
        <div className="flex items-center gap-2 text-[14px] text-[var(--color-text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading rankings…
        </div>
      )}

      {state === "ready" && items.length === 0 && (
        <div className="rounded-[16px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-8 text-center text-[14px] text-[var(--color-text-secondary)]">
          No published candidates in {board?.domain_label ?? "this domain"} yet.
        </div>
      )}

      {state === "ready" && podium.length > 0 && (
        <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="mb-10 grid gap-4 md:grid-cols-3">
          {podium.map((entry, index) => (
            <motion.div key={entry.candidate_id} variants={staggerItem} className={cn("rounded-[18px] border p-5", PODIUM_STYLE[index])}>
              <div className="mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2 text-[13px] font-bold text-[var(--color-text-secondary)]">
                  {index === 0 ? <Crown className="h-4 w-4 text-amber-500" /> : <Medal className="h-4 w-4" />} #{entry.rank}
                </span>
                <span className="text-[12px] font-semibold text-[var(--color-text-muted)]">{entry.domain_label}</span>
              </div>
              <div className="mb-3 flex items-center gap-3">
                <div
                  role={candidateInitials(entry.full_name) ? undefined : "img"}
                  aria-label={candidateInitials(entry.full_name) ? undefined : "Anonymous candidate"}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-accent)] text-[14px] font-bold text-white"
                >
                  {candidateInitials(entry.full_name) || <EyeOff className="h-4 w-4" strokeWidth={1.5} />}
                </div>
                <div>
                  <div className="text-[16px] font-bold text-[var(--color-text-primary)]">{entry.full_name ?? "Candidate"}</div>
                  <div className="text-[12px] text-[var(--color-text-muted)]">{entry.target_role}</div>
                </div>
              </div>
              <div className="mb-3 text-[32px] font-bold text-[var(--color-text-primary)]">{Math.round(entry.verified_score)}</div>
              {entry.is_sample && <SampleBadge className="mb-3 mr-2 inline-block" />}
              {entry.graded_offline && <OfflineGradingMarker className="mb-3 inline-block" />}
              <SkillList skills={entry.top_skills} />
              <EntryActions entry={entry} busy={busyId === entry.candidate_id} onToggle={toggleShortlist} />
            </motion.div>
          ))}
        </motion.div>
      )}

      {state === "ready" && rest.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <h2 className="text-[18px] font-bold text-[var(--color-text-primary)]">{board?.domain_label} rankings</h2>
            <span className="flex items-center gap-2 text-[12px] font-bold text-[var(--color-text-muted)]">
              <Users className="h-4 w-4" /> {board?.total} verified candidates
            </span>
          </div>
          <div className="space-y-2">
            {rest.map((entry) => (
              <div
                key={entry.candidate_id}
                className="flex flex-col gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 md:flex-row md:items-center md:gap-5"
              >
                <div className="w-10 font-mono text-[18px] font-bold text-[var(--color-text-muted)]">#{entry.rank}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-bold text-[var(--color-text-primary)]">{entry.full_name ?? "Candidate"}</span>
                    {entry.is_sample && <SampleBadge />}
                    {entry.graded_offline && <OfflineGradingMarker />}
                  </div>
                  <div className="text-[12px] text-[var(--color-text-muted)]">
                    {entry.target_role} · {entry.domain_label}
                  </div>
                </div>
                <SkillList skills={entry.top_skills} />
                <div className="text-right">
                  <div className="text-[20px] font-bold text-[var(--color-text-primary)]">{Math.round(entry.verified_score)}</div>
                  <div className="flex items-center justify-end gap-1 text-[11px] text-[var(--color-text-muted)]">
                    <ShieldCheck className="h-3 w-3" /> integrity {Math.round(entry.integrity_score)}
                  </div>
                </div>
                <EntryActions entry={entry} busy={busyId === entry.candidate_id} onToggle={toggleShortlist} compact />
              </div>
            ))}
          </div>
        </section>
      )}

      {state === "ready" && totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3 text-[13px] font-bold">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
            className="rounded-[10px] border border-[var(--color-border)] px-4 py-2 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-[var(--color-text-muted)]">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
            className="rounded-[10px] border border-[var(--color-border)] px-4 py-2 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

function SkillList({ skills }: { skills: string[] }) {
  if (!skills.length) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-1.5 md:mb-0">
      {skills.map((skill) => (
        <span key={skill} className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-text-secondary)]">
          {skill}
        </span>
      ))}
    </div>
  );
}

function EntryActions({
  entry,
  busy,
  onToggle,
  compact = false,
}: {
  entry: LeaderboardEntry;
  busy: boolean;
  onToggle: (entry: LeaderboardEntry) => void;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex gap-2", compact ? "" : "mt-4")}>
      <Link
        href={`/dashboard/company/candidate?candidateId=${entry.candidate_id}`}
        className="flex-1 rounded-[10px] bg-[var(--color-accent)] px-4 py-2 text-center text-[12px] font-bold text-white"
      >
        View profile
      </Link>
      <button
        type="button"
        disabled={busy}
        onClick={() => onToggle(entry)}
        aria-label={entry.is_shortlisted ? "Remove from shortlist" : "Shortlist candidate"}
        className="rounded-[10px] border border-[var(--color-border)] px-3 py-2 text-[var(--color-text-secondary)] disabled:opacity-50"
      >
        {entry.is_shortlisted ? <BookmarkCheck className="h-4 w-4 text-[var(--color-accent)]" /> : <Bookmark className="h-4 w-4" />}
      </button>
    </div>
  );
}
