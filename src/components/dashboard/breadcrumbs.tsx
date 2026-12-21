import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Crumbs, type Crumb } from "@/components/ui/page-header";

/** A back link plus the PageHeader crumb trail, for pages that already render their own h1. */
export function Breadcrumbs({
  items,
  backHref,
  backLabel = "Back",
}: {
  items: Crumb[];
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="mb-6 flex min-w-0 flex-wrap items-center gap-3">
      {backHref && (
        <Link
          href={backHref}
          className="inline-flex h-[26px] shrink-0 items-center gap-1 rounded-[6px] pl-1.5 pr-2.5 text-[12.5px] font-medium text-[var(--color-text-secondary)] transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
          {backLabel}
        </Link>
      )}
      <Crumbs crumbs={items} current="span" />
    </div>
  );
}
