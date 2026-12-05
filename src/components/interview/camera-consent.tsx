"use client";

import { useEffect, useRef } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Shown before a backend interview starts: explains the on-device camera check and
 * lets the candidate turn the camera on or continue without it. Neither choice
 * blocks the interview.
 */
export function CameraConsent({
  starting,
  onTurnOn,
  onDecline,
}: {
  starting: boolean;
  onTurnOn: () => void;
  onDecline: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus starts inside the dialog, on "Turn on camera". While the camera is starting that
  // button is disabled, so focus moves to "Continue without camera" instead of the page.
  useEffect(() => {
    const target = starting ? "[data-camera-decline]" : "[data-camera-turn-on]";
    dialogRef.current?.querySelector<HTMLButtonElement>(target)?.focus();
  }, [starting]);

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center overscroll-contain bg-black/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="camera-consent-title"
        aria-describedby="camera-consent-body"
        onKeyDown={(event) => {
          // Keep Tab inside the dialog while it is open.
          if (event.key !== "Tab") return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          if (!buttons.length) return;
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-[22px] bg-[var(--color-card)] p-6 shadow-float ring-1 ring-[var(--color-border-subtle)] md:p-8"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent-ink)]">
            <Camera className="h-5 w-5" strokeWidth={1.75} aria-hidden />
          </span>
          <h2 id="camera-consent-title" className="text-title text-[var(--color-text-primary)]">
            Camera check
          </h2>
        </div>
        <div id="camera-consent-body" className="mt-4 space-y-3 text-[15px] leading-[1.55] text-[var(--color-text-secondary)]">
          <p>
            During the assessment the camera checks that one face is visible and facing the screen. The check runs
            on this device.
          </p>
          <p>
            No video, images or face data are stored or sent. Only events such as &quot;no face for 6 seconds&quot;
            are recorded.
          </p>
          <p>
            You can continue without the camera. That choice is recorded and lowers your integrity score.
          </p>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {/* Stays enabled while starting: a camera that never answers must not block the interview. */}
          <Button data-camera-decline variant="secondary" onClick={onDecline}>
            Continue without camera
          </Button>
          <Button data-camera-turn-on onClick={onTurnOn} loading={starting}>
            {starting ? "Starting camera..." : "Turn on camera"}
          </Button>
        </div>
      </div>
    </div>
  );
}
