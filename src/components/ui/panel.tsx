import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Surface with an 8px radius and a border. The header row appears when title, meta or actions is set. */
export function Panel({
  title,
  meta,
  actions,
  as: Tag = "section",
  flush = false,
  className,
  children,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  as?: "section" | "div" | "article";
  /** Drop the body padding, for lists that run edge to edge. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hasHeader = title != null || meta != null || actions != null;
  return (
    <Tag className={cn("overflow-hidden rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)]", className)}>
      {hasHeader ? (
        <div className="flex min-h-10 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-4 py-1.5">
          <div className="flex min-w-0 items-baseline gap-2">
            {title != null ? <h2 className="truncate text-[13px] font-semibold text-[var(--color-text-primary)]">{title}</h2> : null}
            {meta != null ? <span className="text-[12.5px] tabular-nums text-[var(--color-text-muted)]">{meta}</span> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </Tag>
  );
}
