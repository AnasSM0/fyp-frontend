/** Small marker for scores the offline stub graded, so they are never ranked side by side unlabelled. */
export function OfflineGradingMarker({ className = "" }: { className?: string }) {
  return (
    <span
      className={`rounded-full bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border)] ${className}`}
    >
      offline grading
    </span>
  );
}
