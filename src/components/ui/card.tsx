import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** App surface: Paper on Mist or Mist on Paper, 18px radius. */
export function Card({
  as: Tag = "div",
  tone = "paper",
  padding = "md",
  className,
  children,
}: {
  as?: "div" | "section" | "article";
  tone?: "paper" | "mist";
  padding?: "md" | "lg";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag
      className={cn(
        "rounded-card",
        tone === "paper"
          ? "bg-[var(--color-card)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]"
          : "bg-[var(--color-bg-secondary)]",
        padding === "md" ? "p-5 md:p-6" : "p-6 md:p-8",
        className
      )}
    >
      {children}
    </Tag>
  );
}
