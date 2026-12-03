"use client";

import { useRef } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { Button } from "@/components/ui/button";
import { ReportPreview } from "./report-preview";

/** Centered apple.com hero. The text enters with CSS (works even if JS stalls); the product frame scales with scroll. */
export function Hero() {
  const frameRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: frameRef, offset: ["start end", "center center"] });
  const scale = useTransform(scrollYProgress, [0, 1], [0.92, 1]);

  return (
    <section className="overflow-hidden px-5 pb-20 pt-28 text-center md:px-10 md:pb-28 md:pt-40">
      <h1 className="hero-step mx-auto max-w-[14ch] text-balance text-[48px] font-semibold leading-[1.08] tracking-[-0.03em] text-[var(--color-text-primary)] md:text-hero">
        Stop applying.{" "}
        <br />
        Get discovered.
      </h1>
      <p className="hero-step hero-step-2 mx-auto mt-6 max-w-[36rem] text-[19px] leading-[1.4] tracking-[-0.01em] text-[var(--color-text-secondary)] md:text-intro">
        HirdUp interviews you, scores every answer against a rubric, and lets recruiters come to you.
      </p>
      <div className="hero-step hero-step-3 mt-9 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-7">
        <Button href="/signup?role=candidate" size="lg">
          Start as Student
        </Button>
        <Button href="/signup?role=recruiter" variant="plain" className="text-[17px]">
          Hiring? Start as a recruiter
        </Button>
      </div>

      <div ref={frameRef} className="hero-step hero-step-4 mx-auto mt-16 max-w-[880px] md:mt-20">
        <motion.div
          style={{ scale }}
          className="origin-top motion-reduce:!transform-none rounded-tile bg-[var(--color-bg-secondary)] p-2 shadow-float md:p-3"
        >
          <div className="flex h-7 items-center gap-1.5 px-3" aria-hidden>
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-border)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-border)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-border)]" />
          </div>
          <ReportPreview compact />
        </motion.div>
      </div>
    </section>
  );
}
