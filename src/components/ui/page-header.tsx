import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { SampleBadge } from "@/components/dashboard/sample-badge";

/** The 46px top bar of an app screen. The last crumb is the page heading. */
export function PageHeader({
  crumbs,
  idLabel,
  sample = false,
  actions,
}: {
  crumbs: { label: string; href?: string }[];
  idLabel?: string;
  sample?: boolean;
  actions?: ReactNode;
}) {
  const parents = crumbs.slice(0, -1);
  const current = crumbs[crumbs.length - 1];
  return (
    <header className="flex h-[46px] shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {parents.map((crumb) => (
          <span key={crumb.label} className="flex shrink-0 items-center gap-1.5">
            {crumb.href ? (
              <Link href={crumb.href} className="text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]">
                {crumb.label}
              </Link>
            ) : (
              <span className="text-[var(--color-text-secondary)]">{crumb.label}</span>
            )}
            <ChevronRight className="h-3 w-3 text-[var(--color-text-faint)]" strokeWidth={2} aria-hidden />
          </span>
        ))}
        {current ? <h1 className="truncate text-[15px] font-semibold text-[var(--color-text-primary)]">{current.label}</h1> : null}
        {idLabel ? <span className="shrink-0 font-mono text-[12px] text-[var(--color-text-muted)]">{idLabel}</span> : null}
        {sample ? <SampleBadge className="shrink-0" /> : null}
      </nav>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
