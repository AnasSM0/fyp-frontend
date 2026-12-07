"use client";

import { useEffect, useState } from "react";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { useNextVisitorReset } from "./next-visitor-button";

export const IDLE_MS = 5 * 60 * 1000;
export const GRACE_MS = 30 * 1000;

const INPUT_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * After 5 minutes without input it asks "Still there?". If nobody answers in 30 seconds it
 * resets for the next visitor. Any input, including the answer, starts the count again.
 */
export function IdleGuard() {
  const visit = useBoothVisit();
  const reset = useNextVisitorReset();
  const [asking, setAsking] = useState(false);
  const active = visit !== null;

  useEffect(() => {
    if (!active) return;
    let idleTimer: number | undefined;
    let graceTimer: number | undefined;

    const arm = () => {
      window.clearTimeout(idleTimer);
      window.clearTimeout(graceTimer);
      setAsking(false);
      idleTimer = window.setTimeout(() => {
        setAsking(true);
        graceTimer = window.setTimeout(reset, GRACE_MS);
      }, IDLE_MS);
    };

    arm();
    for (const name of INPUT_EVENTS) window.addEventListener(name, arm, { capture: true, passive: true });
    return () => {
      window.clearTimeout(idleTimer);
      window.clearTimeout(graceTimer);
      for (const name of INPUT_EVENTS) window.removeEventListener(name, arm, { capture: true });
    };
  }, [active, reset]);

  if (!active || !asking) return null;
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 px-6">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-guard-title"
        className="w-full max-w-xl rounded-card bg-[var(--color-bg-primary)] p-10 text-center shadow-[var(--shadow-focus)]"
      >
        <h2 id="idle-guard-title" className="text-[44px] font-semibold leading-[1.05] tracking-[-0.025em]">
          Still there?
        </h2>
        <p className="mt-4 text-[20px] leading-[1.4] text-[var(--color-text-secondary)]">
          This screen starts over for the next visitor in 30 seconds.
        </p>
        <button
          type="button"
          autoFocus
          // The window-level capture listener already restarts the count on this press; the
          // handler makes the intent explicit.
          onClick={() => setAsking(false)}
          className="mt-8 h-14 rounded-full bg-[var(--color-accent)] px-8 text-[20px] font-medium text-white"
        >
          I am still here
        </button>
      </div>
    </div>
  );
}
