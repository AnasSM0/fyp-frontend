/** Marks the seeded sample candidates, so a recruiter never mistakes them for real people. */
export function SampleBadge({ className = "" }: { className?: string }) {
  return (
    <span
      data-testid="sample-badge"
      className={`rounded-full bg-[var(--color-accent-light)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--color-accent-ink)] ${className}`}
    >
      Sample
    </span>
  );
}
