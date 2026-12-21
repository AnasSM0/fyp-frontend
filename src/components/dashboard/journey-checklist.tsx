import { CheckCircle2, Circle } from "lucide-react";
import { cn } from "@/lib/utils";

export interface JourneyChecklistItem {
  label: string;
  description: string;
  complete: boolean;
}

export function JourneyChecklist({
  title,
  items,
}: {
  title: string;
  items: JourneyChecklistItem[];
}) {
  const completeCount = items.filter((item) => item.complete).length;
  const nextIndex = items.findIndex((item) => !item.complete);

  return (
    <section className="rounded-card bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] p-5">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-[17px] font-semibold text-[var(--color-text-primary)]">{title}</h2>
        <span className="text-[13px] text-[var(--color-text-secondary)] tabular-nums">
          {completeCount} of {items.length} done
        </span>
      </div>
      <ol className="divide-y divide-[var(--color-border-subtle)]">
        {items.map((item, index) => (
          <li key={item.label} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            {item.complete ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-verified)]" strokeWidth={1.5} aria-hidden />
            ) : (
              <Circle
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  index === nextIndex ? "text-[var(--color-text-primary)]" : "text-[var(--color-text-muted)]"
                )}
                strokeWidth={1.5}
                aria-hidden
              />
            )}
            <div>
              <div
                className={cn(
                  "text-[14px] font-medium",
                  item.complete ? "text-[var(--color-text-secondary)]" : "text-[var(--color-text-primary)]"
                )}
              >
                {item.label}
                <span className="sr-only">{item.complete ? ", Completed" : ", Not done"}</span>
              </div>
              <p className="mt-0.5 text-[13px] leading-5 text-[var(--color-text-muted)]">{item.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
