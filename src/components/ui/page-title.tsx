import type { ReactNode } from "react";

/** Large title at the top of every app screen, Apple style. */
export function PageTitle({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--color-text-primary)] md:text-large-title">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-[44rem] text-[15px] leading-[1.5] text-[var(--color-text-secondary)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
