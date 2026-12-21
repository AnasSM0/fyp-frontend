import { Chip } from "@/components/ui/chip";
import { MarkTicks } from "@/components/ui/mark-ticks";
import { StatusLabel } from "@/components/ui/status-glyph";

/** Per-question marks are stored out of 100. Their average is the score shown. */
const EVIDENCE = [
  { ref: "Q1", topic: "REST pagination", kind: "Written", score: 84 },
  { ref: "Q2", topic: "Index for a slow query", kind: "Written", score: 70 },
  { ref: "Q3", topic: "Debounce function", kind: "Code", score: 92 },
  { ref: "Q4", topic: "Project trade-offs", kind: "Chat", score: 82 },
];

/** A compact marked assessment report with example data. Server-rendered, so it reads without JavaScript. */
export function ReportPreview() {
  return (
    <div className="overflow-hidden rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[13px] text-[var(--color-text-primary)]">
      <div className="flex min-h-11 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-4 py-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold">Assessment report</h3>
          <p className="truncate text-[12.5px] text-[var(--color-text-muted)]">Backend Developer, mid level</p>
        </div>
        <Chip>Example data</Chip>
      </div>

      <div className="flex items-end justify-between gap-4 px-4 py-4">
        <div>
          <div className="text-[12.5px] text-[var(--color-text-muted)]">Verified score</div>
          <div className="mt-1.5 flex items-baseline gap-0.5 tabular-nums">
            <span className="text-[32px] font-semibold leading-[0.9] tracking-[-0.04em]">82</span>
            <span className="text-[14px] text-[var(--color-text-muted)]">/100</span>
          </div>
        </div>
        <div className="text-right">
          <StatusLabel status="published">Published</StatusLabel>
          <div className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">Integrity checks: no flags</div>
        </div>
      </div>

      <ul className="border-t border-[var(--color-border-subtle)]">
        {EVIDENCE.map((row) => (
          <li
            key={row.ref}
            className="flex h-10 items-center gap-3 border-b border-[var(--color-border-subtle)] px-4"
          >
            <span className="w-6 shrink-0 font-mono text-[12px] text-[var(--color-text-secondary)]">{row.ref}</span>
            <span className="min-w-0 flex-1 truncate">{row.topic}</span>
            <Chip dot className="hidden sm:inline-flex">
              {row.kind}
            </Chip>
            <MarkTicks score={row.score} className="hidden sm:inline-flex" />
            <span className="w-[46px] shrink-0 text-right text-[12.5px] tabular-nums text-[var(--color-text-secondary)]">
              {row.score}/100
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-1.5 bg-[var(--color-bg-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="truncate font-medium">Interview request: Backend Engineer Intern</div>
          <div className="text-[12.5px] tabular-nums text-[var(--color-text-muted)]">PKR 120,000 to 150,000 a month, hybrid</div>
        </div>
        <StatusLabel status="pending">Pending</StatusLabel>
      </div>
    </div>
  );
}
