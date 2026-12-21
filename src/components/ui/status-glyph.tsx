import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type GlyphStatus = "published" | "draft" | "pending" | "declined" | "error";

const DEFAULT_LABEL: Record<GlyphStatus, string> = {
  published: "Published",
  draft: "Draft",
  pending: "Pending",
  declined: "Declined",
  error: "Error",
};

const COLOR: Record<GlyphStatus, string> = {
  published: "text-[var(--color-verified)]",
  draft: "text-[var(--color-text-muted)]",
  pending: "text-[var(--color-warning)]",
  declined: "text-[var(--color-error)]",
  error: "text-[var(--color-error)]",
};

function Shape({ status }: { status: GlyphStatus }) {
  switch (status) {
    case "published":
      return (
        <>
          <circle cx="7" cy="7" r="6" fill="currentColor" />
          <path d="M4.3 7.2l1.8 1.8 3.6-3.8" stroke="var(--color-surface)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "draft":
      return <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.2 2" />;
    case "pending":
      return (
        <>
          <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M7 3.2a3.8 3.8 0 0 1 0 7.6z" fill="currentColor" />
        </>
      );
    case "declined":
      return (
        <>
          <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5 5l4 4M9 5l-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </>
      );
    case "error":
      return (
        <>
          <circle cx="7" cy="7" r="6" fill="currentColor" />
          <path d="M7 4v3.6" stroke="var(--color-surface)" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="7" cy="9.7" r="0.9" fill="var(--color-surface)" />
        </>
      );
  }
}

/** 14px status glyph. The colour is the only place a status colour appears. */
export function StatusGlyph({
  status,
  label,
  decorative = false,
  className,
}: {
  status: GlyphStatus;
  label?: string;
  /** Hide from assistive tech when a text label already sits next to it. */
  decorative?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 14 14"
      width={14}
      height={14}
      className={cn("inline-block shrink-0", COLOR[status], className)}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : (label ?? DEFAULT_LABEL[status])}
      aria-hidden={decorative || undefined}
    >
      <Shape status={status} />
    </svg>
  );
}

/** Glyph plus quiet label. The label stays in secondary text, never the status colour. */
export function StatusLabel({ status, children, className }: { status: GlyphStatus; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-[var(--color-text-secondary)]", className)}>
      <StatusGlyph status={status} decorative />
      {children}
    </span>
  );
}
