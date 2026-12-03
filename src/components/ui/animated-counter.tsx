"use client";

/**
 * Shows a figure. App screens do not animate numbers on scroll (spec), and the real value
 * must be in the server HTML so no-JS readers and screen readers never see 0.
 */
export function AnimatedCounter({ value }: { value: number; duration?: number }) {
  return (
    <span data-counter-value={String(value)} className="tabular-nums">
      {value}
    </span>
  );
}

/** Static horizontal bar. `color` is a background class, e.g. bg-[var(--color-accent)]. App screens do not animate on scroll. */
export function ScoreBar({ pct, color }: { pct: number; color: string; delay?: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-subtle)]" role="presentation">
      <div className={`h-full origin-left rounded-full ${color}`} style={{ transform: `scaleX(${clamped / 100})` }} />
    </div>
  );
}
