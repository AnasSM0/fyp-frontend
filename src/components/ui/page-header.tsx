import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { SampleBadge } from "@/components/dashboard/sample-badge";

export type Crumb = { label: string; href?: string };

/**
 * The crumb trail: parents as muted links, the current item in primary text.
 * PageHeader renders the current item as the page's h1; Breadcrumbs keeps it a span
 * because those pages already have their own h1.
 */
export function Crumbs({
  crumbs,
  current: CurrentTag = "h1",
  children,
}: {
  crumbs: Crumb[];
  current?: "h1" | "span";
  children?: ReactNode;
}) {
  const parents = crumbs.slice(0, -1);
  const current = crumbs[crumbs.length - 1];
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      {parents.map((crumb, index) => (
        <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
          {crumb.href ? (
            <Link href={crumb.href} className="truncate text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]">
              {crumb.label}
            </Link>
          ) : (
            <span className="truncate text-[var(--color-text-secondary)]">{crumb.label}</span>
          )}
          <ChevronRight className="h-3 w-3 shrink-0 text-[var(--color-text-faint)]" strokeWidth={2} aria-hidden />
        </span>
      ))}
      {current ? (
        <CurrentTag
          className={
            CurrentTag === "h1"
              ? "truncate text-[15px] font-semibold text-[var(--color-text-primary)]"
              : "truncate font-medium text-[var(--color-text-primary)]"
          }
        >
          {current.label}
        </CurrentTag>
      ) : null}
      {children}
    </nav>
  );
}

/** The 46px top bar of an app screen. The last crumb is the page heading. */
export function PageHeader({
  crumbs,
  idLabel,
  sample = false,
  actions,
}: {
  crumbs: Crumb[];
  idLabel?: string;
  sample?: boolean;
  actions?: ReactNode;
}) {
  return (
    <header className="flex h-[46px] shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4">
      <Crumbs crumbs={crumbs}>
        {idLabel ? <span className="shrink-0 font-mono text-[12px] text-[var(--color-text-muted)]">{idLabel}</span> : null}
        {sample ? <SampleBadge className="shrink-0" /> : null}
      </Crumbs>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
