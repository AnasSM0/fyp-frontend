import { cn } from "@/lib/utils";

export type ReportFocus = "all" | "evidence" | "score" | "published" | "request";

const EVIDENCE = [
  { ref: "Q1", topic: "Paginating a REST endpoint", kind: "Written", score: 8 },
  { ref: "Q2", topic: "Choosing an index for a slow query", kind: "Written", score: 7 },
  { ref: "Q3", topic: "Debounce function", kind: "Code", score: 9 },
  { ref: "Q4", topic: "Trade-offs in your final-year project", kind: "Chat", score: 8 },
];

/**
 * The page's one rich object: a marked assessment report, built from what the product produces.
 * `focus` dims everything except one part, so the evidence story can point at it.
 */
export function ReportPreview({ focus = "all", compact = false }: { focus?: ReportFocus; compact?: boolean }) {
  const dim = (part: Exclude<ReportFocus, "all">) =>
    cn("transition-opacity duration-500 ease-out", focus !== "all" && focus !== part && "opacity-30");

  return (
    <div className="overflow-hidden rounded-[22px] bg-[var(--color-card)] text-left text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
      <div className="flex items-center justify-between px-6 pt-5">
        <div>
          <div className="text-[15px] font-semibold">Assessment report</div>
          <div className="text-[13px] text-[var(--color-text-secondary)]">Backend Developer, mid level</div>
        </div>
        <span className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-secondary)]">
          Sample
        </span>
      </div>

      <div className="flex items-end justify-between gap-6 px-6 pb-5 pt-6">
        <div className={dim("score")}>
          <div className="text-[13px] text-[var(--color-text-secondary)]">Verified score</div>
          <div className="mt-1 flex items-baseline gap-1 tabular-nums">
            <span className="text-[64px] font-semibold leading-none tracking-[-0.03em]">82</span>
            <span className="text-[17px] text-[var(--color-text-secondary)]">/100</span>
          </div>
        </div>
        <div className={cn("text-right", dim("published"))}>
          <div className="flex items-center justify-end gap-2 text-[14px] font-medium">
            <span className="h-2 w-2 rounded-full bg-[var(--color-verified)]" aria-hidden />
            Published
          </div>
          <div className="mt-1 text-[13px] text-[var(--color-text-secondary)]">Integrity checks: no flags</div>
        </div>
      </div>

      <div className={cn("border-t border-[var(--color-border-subtle)] px-6 py-4", dim("evidence"))}>
        <div className="mb-1 text-[13px] text-[var(--color-text-secondary)]">Evidence behind the score</div>
        <ul>
          {EVIDENCE.map((row, i) => (
            <li
              key={row.ref}
              className={cn(
                "grid h-10 grid-cols-[28px_1fr_auto_44px] items-center gap-3 text-[14px]",
                compact && i === 3 && "hidden sm:grid"
              )}
            >
              <span className="text-[13px] text-[var(--color-text-secondary)] tabular-nums">{row.ref}</span>
              <span className="truncate">{row.topic}</span>
              <span className="text-[12px] text-[var(--color-text-secondary)]">{row.kind}</span>
              <span className="text-right text-[14px] font-medium tabular-nums">{row.score}/10</span>
            </li>
          ))}
        </ul>
      </div>

      <div
        className={cn(
          "flex flex-col gap-3 bg-[var(--color-bg-secondary)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between",
          dim("request")
        )}
      >
        <div className="min-w-0">
          <div className="truncate text-[14px] font-medium">Interview request: Backend Engineer Intern</div>
          <div className="text-[13px] text-[var(--color-text-secondary)] tabular-nums">PKR 120,000 - 150,000 / month, hybrid</div>
        </div>
        <div className="flex gap-2" aria-hidden>
          <span className="inline-flex h-8 items-center rounded-full bg-[var(--color-accent)] px-3.5 text-[13px] font-medium text-white">
            Accept
          </span>
          <span className="inline-flex h-8 items-center rounded-full bg-[var(--color-bg-primary)] px-3.5 text-[13px] font-medium text-[var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
            Decline
          </span>
        </div>
      </div>
    </div>
  );
}
