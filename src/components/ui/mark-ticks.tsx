import { markTicksFilled } from "@/lib/ui/score";
import { cn } from "@/lib/utils";

/** Ten small bars for a per-question score stored out of 100. `null` means not marked yet. */
export function MarkTicks({ score, className }: { score: number | null; className?: string }) {
  const filled = markTicksFilled(score);
  return (
    <span
      role="img"
      aria-label={score == null ? "Not marked" : `${score} out of 100`}
      className={cn("inline-flex items-center gap-[3px]", className)}
    >
      {Array.from({ length: 10 }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className={cn("h-[9px] w-[5px] rounded-[1.5px]", i < filled ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]")}
        />
      ))}
    </span>
  );
}
