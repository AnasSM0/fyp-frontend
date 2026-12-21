import { Button } from "@/components/ui/button";

/** Example rows only. Anonymous IDs, no names. */
const ROWS = [
  { rank: 1, id: "HU-0731", domain: "Full stack", score: 91 },
  { rank: 2, id: "HU-0613", domain: "Backend", score: 88 },
  { rank: 3, id: "HU-0207", domain: "AI and ML", score: 86 },
  { rank: 4, id: "HU-0945", domain: "Frontend", score: 84 },
  { rank: 5, id: "HU-0358", domain: "Database", score: 83 },
];

const ROW = "grid grid-cols-[32px_76px_minmax(0,1fr)_56px] items-center gap-3 px-4";

/** Leaderboard preview, as a plain list with example data. */
export function Rankings() {
  return (
    <section id="rankings" className="scroll-mt-16 border-t border-[var(--color-border-subtle)] px-5 py-16 md:px-8 md:py-24">
      <div className="mx-auto max-w-[1080px]">
        <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] md:text-headline">Ranked by verified score</h2>
        <p className="mt-3 max-w-[52ch] text-[17px] leading-[1.5] text-[var(--color-text-secondary)]">
          A global leaderboard and one per domain, built from published assessment reports.
        </p>

        <div className="mt-8 overflow-hidden rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[13px]">
          <div className={`${ROW} h-9 border-b border-[var(--color-border-subtle)] text-[12px] font-medium text-[var(--color-text-muted)]`}>
            <span>Rank</span>
            <span>Candidate</span>
            <span>Domain</span>
            <span className="text-right">Score</span>
          </div>
          <ol>
            {ROWS.map((row) => (
              <li key={row.rank} className={`${ROW} h-10 border-b border-[var(--color-border-subtle)] last:border-b-0`}>
                <span className="tabular-nums text-[var(--color-text-muted)]">{row.rank}</span>
                <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">{row.id}</span>
                <span className="truncate text-[var(--color-text-primary)]">{row.domain}</span>
                <span className="text-right font-medium tabular-nums text-[var(--color-text-primary)]">
                  {row.score}
                  <span className="font-normal text-[var(--color-text-muted)]">/100</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-4 flex flex-col items-start justify-between gap-3 text-[13px] text-[var(--color-text-secondary)] sm:flex-row sm:items-center">
          <span>Example data. The live leaderboard is in the recruiter portal.</span>
          <Button href="/dashboard/company/leaderboard" variant="plain" className="text-[14px]">
            Open the leaderboard
          </Button>
        </div>
      </div>
    </section>
  );
}
