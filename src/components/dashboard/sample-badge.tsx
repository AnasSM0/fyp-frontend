import { Chip } from "@/components/ui/chip";

/** Marks the seeded sample candidates, so a recruiter never mistakes them for real people. */
export function SampleBadge({ className = "" }: { className?: string }) {
  return (
    <Chip data-testid="sample-badge" className={className}>
      Sample
    </Chip>
  );
}
