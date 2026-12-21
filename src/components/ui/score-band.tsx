import { scoreBand } from "@/lib/ui/score";

/** Thin bar for a 0-100 score, with the band name and the range that band covers. */
export function ScoreBand({ score }: { score: number }) {
  const value = Math.min(100, Math.max(0, score));
  const band = scoreBand(value);
  const top = band.next == null ? 100 : band.next - 1;
  return (
    <div data-allow-gradient className="flex min-w-[160px] flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-medium text-[var(--color-text-primary)]">{band.name}</span>
        <span className="tabular-nums text-[var(--color-text-secondary)]">
          {band.floor} to {top}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-[var(--color-border)]" aria-hidden>
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,var(--color-accent-border),var(--color-accent))]"
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}
