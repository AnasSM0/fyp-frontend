import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Small key cap. `onAccent` makes it translucent white for use inside a violet button. */
export function Kbd({ children, onAccent = false }: { children: ReactNode; onAccent?: boolean }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border px-1 font-sans text-[11px] font-medium leading-none",
        onAccent
          ? "border-white/25 bg-white/15 text-white/90"
          : "border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]"
      )}
    >
      {children}
    </kbd>
  );
}
