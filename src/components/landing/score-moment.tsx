"use client";

import { useEffect, useRef, useState } from "react";

const TARGET = 82;

/** The black big-number section. Counts up once when it first comes into view; reduced motion shows 82 at once. */
export function ScoreMoment() {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(TARGET);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already visible: no count
    setValue(0);
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / 1200);
          setValue(Math.round(TARGET * (1 - Math.pow(1 - t, 3))));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.6 }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="text-center">
      <p className="text-[21px] font-semibold text-[#A1A1A6]">Verified score</p>
      <p className="mt-2 text-[120px] font-semibold leading-none tracking-[-0.04em] text-[#F5F5F7] tabular-nums md:text-[200px]">
        <span aria-hidden>{value}</span>
        <span className="sr-only">82 out of 100</span>
      </p>
      <p className="mx-auto mt-6 max-w-[30rem] text-[19px] leading-[1.4] text-[#A1A1A6] md:text-intro">
        Out of 100, with every answer behind it. Recruiters read the evidence, not just the number.
      </p>
    </div>
  );
}
