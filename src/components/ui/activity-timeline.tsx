import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Dots joined by a hairline. The newest item can take the accent dot. */
export function ActivityTimeline({ items }: { items: { id: string; title: ReactNode; time: string; accent?: boolean }[] }) {
  return (
    <ol className="flex flex-col">
      {items.map((item, index) => (
        <li key={item.id} className="relative flex gap-3 pb-4 last:pb-0">
          {index < items.length - 1 ? (
            <span className="absolute left-[3px] top-3 h-[calc(100%-4px)] w-px bg-[var(--color-border)]" aria-hidden />
          ) : null}
          <span
            className={cn(
              "relative mt-[5px] h-[7px] w-[7px] shrink-0 rounded-full",
              item.accent ? "bg-[var(--color-accent)]" : "bg-[var(--color-text-faint)]"
            )}
            aria-hidden
          />
          <div className="min-w-0 text-[13px] text-[var(--color-text-primary)]">
            <div className="break-words">{item.title}</div>
            <div className="text-[12px] tabular-nums text-[var(--color-text-muted)]">{item.time}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
