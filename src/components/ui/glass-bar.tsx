"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Translucent top bar. The hairline appears only once content scrolls underneath. */
export function GlassBar({
  as: Tag = "header",
  className,
  scrollTarget,
  children,
}: {
  as?: "header" | "nav";
  className?: string;
  /** Element id whose scroll position decides the hairline; defaults to the window. */
  scrollTarget?: string;
  children: ReactNode;
}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const target = scrollTarget ? document.getElementById(scrollTarget) : null;
    const read = () => setScrolled((target ? target.scrollTop : window.scrollY) > 0);
    read();
    const source: HTMLElement | Window = target ?? window;
    source.addEventListener("scroll", read, { passive: true });
    return () => source.removeEventListener("scroll", read);
  }, [scrollTarget]);

  return (
    <Tag
      className={cn(
        "glass border-b transition-[border-color] duration-200",
        scrolled ? "border-[var(--color-border-subtle)]" : "border-transparent",
        className
      )}
    >
      {children}
    </Tag>
  );
}
