import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Neutral pill for answer types, skills and filter values. No colour variants. */
export function Chip({
  children,
  dot = false,
  className,
  ...rest
}: { children: ReactNode; dot?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      {...rest}
      className={cn(
        "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-text-secondary)]",
        className
      )}
    >
      {dot ? <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--color-text-faint)]" aria-hidden /> : null}
      {children}
    </span>
  );
}
