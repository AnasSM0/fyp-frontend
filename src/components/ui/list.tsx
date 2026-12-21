import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusGlyph, type GlyphStatus } from "./status-glyph";

/** Group header on a subtle band, with an optional glyph, a label and a count. */
export function ListGroup({
  status,
  label,
  count,
  children,
}: {
  status?: GlyphStatus;
  label: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label}>
      <div className="flex h-8 items-center gap-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-3 text-[12.5px]">
        {status ? <StatusGlyph status={status} decorative /> : null}
        <span className="font-medium text-[var(--color-text-primary)]">{label}</span>
        {count != null ? <span className="tabular-nums text-[var(--color-text-muted)]">{count}</span> : null}
      </div>
      {children}
    </div>
  );
}

const MAIN = "flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left text-[13px] outline-offset-[-2px]";

/**
 * One row of a Linear-style list. `href` makes the content a link, `onSelect` makes it a button.
 * `actions` show on hover, keyboard focus and selection, and always on touch screens.
 */
export function ListRow({
  selected = false,
  href,
  onSelect,
  actions,
  className,
  children,
}: {
  selected?: boolean;
  href?: string;
  onSelect?: () => void;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-selected={selected ? "true" : undefined}
      className={cn(
        "group/row flex items-center border-b border-[var(--color-border-subtle)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)] motion-reduce:transition-none",
        selected && "bg-[var(--color-accent-light)] shadow-[inset_2px_0_0_var(--color-accent)] hover:bg-[var(--color-accent-light)]",
        className
      )}
    >
      {href ? (
        <Link href={href} className={MAIN} aria-current={selected ? "true" : undefined}>
          {children}
        </Link>
      ) : onSelect ? (
        <button type="button" onClick={onSelect} className={MAIN} aria-pressed={selected}>
          {children}
        </button>
      ) : (
        <div className={MAIN}>{children}</div>
      )}
      {actions ? (
        <div className="flex shrink-0 items-center gap-1.5 pr-3 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/row:opacity-100 group-data-[selected=true]/row:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
