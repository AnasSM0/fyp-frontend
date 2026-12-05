"use client";

import type { RefObject } from "react";
import { CameraOff } from "lucide-react";
import type { FaceStatus } from "@/lib/face-check/face-tracker";
import type { CameraState } from "@/lib/face-check/use-face-check";

const STATUS_TEXT: Record<FaceStatus, string> = {
  face: "Face detected",
  no_face: "No face",
  multiple_faces: "More than one face",
  facing_away: "Facing away",
};

function statusLine(cameraState: CameraState, status: FaceStatus | null): string {
  if (cameraState === "off") return "Camera off";
  if (cameraState === "on" && status) return STATUS_TEXT[status];
  return "Starting camera";
}

/**
 * A small mirrored self-view with the face status. It sits in the page's bottom bar
 * (in the layout flow, bottom-right corner), so it never covers the question, the
 * answer fields or the buttons.
 */
export function CameraSelfView({
  cameraState,
  status,
  videoRef,
  onTurnOn,
}: {
  cameraState: CameraState;
  status: FaceStatus | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  onTurnOn: () => void;
}) {
  const on = cameraState === "on";
  const text = statusLine(cameraState, status);
  const flagged = on && status !== null && status !== "face";
  const dot = cameraState === "off" ? "bg-[var(--color-text-muted)]" : flagged ? "bg-[var(--color-warning)]" : on && status === "face" ? "bg-[var(--color-verified)]" : "bg-[var(--color-border-main)]";

  return (
    <div
      data-testid="camera-self-view"
      className="flex shrink-0 items-center gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-1.5 pr-3"
    >
      <div className="relative h-[42px] w-[56px] shrink-0 sm:h-[54px] sm:w-[72px] overflow-hidden rounded-[10px] bg-[var(--color-bg-dark)]">
        {/* Always mounted so the stream can attach the moment it arrives. Mirrored, as people expect of a self-view. */}
        <video
          ref={videoRef}
          aria-label="Camera self-view"
          muted
          playsInline
          autoPlay
          className={`h-full w-full -scale-x-100 object-cover ${on ? "" : "hidden"}`}
        />
        {!on && (
          <span className="absolute inset-0 flex items-center justify-center text-[var(--color-text-inverse-muted)]" aria-hidden>
            <CameraOff className="h-4 w-4" strokeWidth={1.75} />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-[var(--color-text-primary)]">
          <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden />
          {text}
        </p>
        {cameraState === "off" ? (
          <button
            type="button"
            onClick={onTurnOn}
            className="mt-0.5 whitespace-nowrap text-[13px] font-medium text-[var(--color-accent-ink)] underline-offset-4 hover:underline"
          >
            Turn camera back on
          </button>
        ) : (
          <p className="mt-0.5 hidden whitespace-nowrap text-[12px] text-[var(--color-text-muted)] sm:block">Checked on this device</p>
        )}
      </div>
    </div>
  );
}
