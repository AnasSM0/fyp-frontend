import Link from "next/link";
import { LucideIcon } from "lucide-react";

export function MarketplaceEmptyState({
  icon: Icon,
  title,
  description,
  actionHref,
  actionLabel,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="rounded-card border border-dashed border-[var(--color-border)] p-8 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)]">
        <Icon className="h-6 w-6" strokeWidth={1.5} />
      </div>
      <h2 className="mt-4 text-title text-[var(--color-text-primary)]">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--color-text-secondary)]">{description}</p>
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97]"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
