"use client";

import { useEffect, useRef, useState } from "react";
import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";
import { cn } from "@/lib/utils";
import { ReportPreview, type ReportFocus } from "./report-preview";

const STEPS: { focus: Exclude<ReportFocus, "all">; title: string; body: string }[] = [
  {
    focus: "evidence",
    title: "Answer real questions",
    body: "Written, code and chat-style questions picked for your target role and level. Every answer is kept as evidence.",
  },
  {
    focus: "score",
    title: "Get a score you can explain",
    body: "Each answer is marked against a rubric, so the score out of 100 comes with the reasons behind it.",
  },
  {
    focus: "published",
    title: "Publish when you are ready",
    body: `Score ${PUBLISH_MIN_VERIFIED_SCORE} or more to publish your profile. Hide your name until a recruiter asks, if you prefer.`,
  },
  {
    focus: "request",
    title: "Let recruiters come to you",
    body: "Recruiters search by meaning and send interview requests with the role and salary range. You accept or decline.",
  },
];

/** How a score is earned, told as you scroll: the report stays pinned and each step lights up its part. */
export function EvidenceStory() {
  const [active, setActive] = useState(0);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    stepRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="grid gap-12 md:grid-cols-[1fr_1.1fr] md:gap-16">
      <ol className="flex flex-col gap-10 md:gap-0">
        {STEPS.map((step, i) => (
          <li
            key={step.focus}
            ref={(el) => {
              stepRefs.current[i] = el;
            }}
            data-step={i}
            className="flex flex-col justify-center md:min-h-[70vh]"
          >
            <h3
              className={cn(
                "text-[28px] font-semibold leading-[1.14] tracking-[-0.02em] transition-colors duration-300 md:text-tile",
                active === i ? "text-[var(--color-text-primary)]" : "text-[var(--color-text-primary)] md:text-[var(--color-text-secondary)]"
              )}
            >
              {step.title}
            </h3>
            <p className="mt-3 max-w-[30rem] text-[17px] leading-[1.47] text-[var(--color-text-secondary)]">{step.body}</p>
          </li>
        ))}
      </ol>
      <div className="hidden md:block">
        <div className="sticky top-[calc(50vh-220px)]">
          <ReportPreview focus={STEPS[active]?.focus ?? "all"} />
        </div>
      </div>
    </div>
  );
}
