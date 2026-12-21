import type { ReactNode } from "react";
import { Button } from "./button";

/** One line saying what is missing, plus the next action. */
export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-8 sm:items-center sm:text-center">
      <p className="max-w-[44ch] text-[13px] text-[var(--color-text-secondary)]">{title}</p>
      {action}
    </div>
  );
}

/** Plain-language error with a Retry button when the caller can retry. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-4 py-8 sm:items-center sm:text-center">
      <p className="max-w-[44ch] text-[13px] text-[var(--color-text-primary)]">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

/** Placeholder rows shown while a list loads. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-3 border-b border-[var(--color-border-subtle)] px-3">
          <span className="h-3 w-3.5 rounded-full bg-[var(--color-bg-subtle)] motion-safe:animate-pulse" />
          <span className="h-3 flex-1 rounded-[4px] bg-[var(--color-bg-subtle)] motion-safe:animate-pulse" style={{ maxWidth: `${70 - (i % 3) * 14}%` }} />
        </div>
      ))}
    </div>
  );
}
