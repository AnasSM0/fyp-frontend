import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/utils";

const ROWS = [
  { rank: 1, name: "Ayesha Siddiqui", uni: "LUMS", domain: "Full stack", score: 91, status: "Open to requests" },
  { rank: 2, name: "Usman Tariq", uni: "FAST NUCES", domain: "Backend", score: 88, status: "Interviewing" },
  { rank: 3, name: "Mehwish Raza", uni: "NUST", domain: "AI / ML", score: 86, status: "Open to requests" },
  { rank: 4, name: "Daniyal Ahmed", uni: "COMSATS", domain: "Frontend", score: 84, status: "Open to requests" },
  { rank: 5, name: "Sana Malik", uni: "GIKI", domain: "Database", score: 83, status: "Interviewing" },
];

/** Leaderboard preview with example data. */
export function Rankings() {
  return (
    <Reveal>
      <div className="overflow-hidden rounded-tile bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
        <div className="hidden h-12 grid-cols-[64px_1fr_160px_72px_170px] items-center gap-4 border-b border-[var(--color-border-subtle)] px-8 text-[13px] text-[var(--color-text-secondary)] md:grid">
          <span>Rank</span>
          <span>Student</span>
          <span>Domain</span>
          <span className="text-right">Score</span>
          <span>Status</span>
        </div>
        {ROWS.map((row) => (
          <div
            key={row.rank}
            className="grid grid-cols-[36px_1fr_auto] items-center gap-4 border-b border-[var(--color-border-subtle)] px-5 py-3.5 last:border-b-0 md:h-16 md:grid-cols-[64px_1fr_160px_72px_170px] md:px-8 md:py-0"
          >
            <span className="text-[15px] text-[var(--color-text-secondary)] tabular-nums">{row.rank}</span>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-medium">{row.name}</div>
              <div className="text-[13px] text-[var(--color-text-secondary)]">
                {row.uni}
                <span className="md:hidden">, {row.domain}</span>
              </div>
            </div>
            <span className="hidden text-[15px] text-[var(--color-text-secondary)] md:block">{row.domain}</span>
            <span className="text-right text-[17px] font-semibold tabular-nums">{row.score}</span>
            <span className="hidden items-center gap-2 text-[14px] text-[var(--color-text-secondary)] md:flex">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  row.status === "Interviewing" ? "bg-[var(--color-warning)]" : "bg-[var(--color-verified)]"
                )}
                aria-hidden
              />
              {row.status}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-col items-start justify-between gap-3 text-[13px] text-[var(--color-text-secondary)] sm:flex-row sm:items-center">
        <span>Example data. The live leaderboard is in the recruiter portal.</span>
        <Button href="/dashboard/company/leaderboard" variant="plain" className="text-[15px]">
          Open the leaderboard
        </Button>
      </div>
    </Reveal>
  );
}
