import { StatusLabel, type GlyphStatus } from "@/components/ui/status-glyph";

// Each marketplace status maps to one of the five glyph shapes.
const STATUS_GLYPH: Record<string, GlyphStatus> = {
  pending: "pending",
  accepted: "published",
  declined: "declined",
  published: "published",
  unpublished: "draft",
  saved: "draft",
  open: "published",
  interviewing: "pending",
  paused: "draft",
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
    <StatusLabel status={STATUS_GLYPH[status] ?? "draft"} className={className}>
      {toSentence(label ?? status)}
    </StatusLabel>
  );
}
