import { cn } from "@/lib/utils";

// Status reads as a small dot plus quiet text, so it carries meaning without a coloured pill.
const STATUS_DOT: Record<string, string> = {
  pending: "bg-[var(--color-warning)]",
  accepted: "bg-[var(--color-verified)]",
  declined: "bg-rose-500",
  published: "bg-[var(--color-verified)]",
  unpublished: "bg-[var(--color-text-muted)]",
  saved: "bg-[var(--color-accent)]",
  open: "bg-[var(--color-verified)]",
  interviewing: "bg-sky-500",
  paused: "bg-[var(--color-text-muted)]",
};

function toSentence(value: string) {
  const text = value.replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function MarketplaceStatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium text-[var(--color-text-secondary)]",
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[status] ?? "bg-[var(--color-text-muted)]")} aria-hidden />
      {toSentence(label ?? status)}
    </span>
  );
}
