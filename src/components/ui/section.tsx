import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONE = {
  paper: "bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]",
  mist: "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]",
  black: "bg-black text-[#F5F5F7]",
};

/** Landing page band with apple.com vertical rhythm and a centered container. */
export function Section({
  tone = "paper",
  id,
  className,
  containerClassName,
  children,
}: {
  tone?: keyof typeof TONE;
  id?: string;
  className?: string;
  containerClassName?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn("scroll-mt-16 px-5 py-20 md:px-10 md:py-[120px]", TONE[tone], className)}>
      <div className={cn("mx-auto w-full max-w-[1080px]", containerClassName)}>{children}</div>
    </section>
  );
}
