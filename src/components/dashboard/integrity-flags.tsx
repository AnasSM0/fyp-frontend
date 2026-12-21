import { cn } from "@/lib/utils";

/** Browser and camera events the assessment page records, in plain words for a reader. */
export const INTEGRITY_FLAG_LABEL: Record<string, string> = {
  CAMERA_DENIED: "Camera off",
  NO_FACE_DETECTED: "No face visible",
  MULTIPLE_FACES_DETECTED: "More than one face",
  FACE_AWAY: "Facing away from screen",
  // "Attempt", not "blocked": reports from before pastes were blocked use the same type.
  PASTE_ATTEMPT: "Paste attempt",
  COPY_ATTEMPT: "Copy attempt",
  TAB_HIDDEN: "Left the tab",
  WINDOW_BLUR: "Window lost focus",
  WINDOW_FOCUS_LOST: "Window lost focus",
  LONG_INACTIVITY: "Inactive for a minute",
  RIGHT_CLICK: "Right-click",
  FULLSCREEN_EXIT: "Left fullscreen",
  EXCESSIVE_MOVEMENT: "Excessive movement",
};

/** Server-side signals: they have their own evidence list, so they are not repeated here. */
const SERVER_ONLY_TYPES = new Set(["FAST_RESPONSE_ANOMALY", "PASTE_HEAVY", "CODE_SIMILARITY", "AI_TEXT_PATTERN"]);

export const CAMERA_OFF_NOTE = "The camera was off for part or all of this assessment.";

/** Counted browser and camera flags, highest first. Accepts any shape: old reports have none. */
export function browserIntegrityFlags(eventsByType: unknown): Array<{ type: string; label: string; count: number }> {
  if (!eventsByType || typeof eventsByType !== "object" || Array.isArray(eventsByType)) return [];
  const flags: Array<{ type: string; label: string; count: number }> = [];
  for (const [type, raw] of Object.entries(eventsByType as Record<string, unknown>)) {
    const count = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(count) || count <= 0 || SERVER_ONLY_TYPES.has(type)) continue;
    flags.push({ type, label: INTEGRITY_FLAG_LABEL[type] ?? type, count });
  }
  return flags.sort((a, b) => b.count - a.count);
}

/** Browser and camera flags for a student or recruiter reader: evidence for review, not a verdict. */
export function IntegrityFlagList({ eventsByType, className }: { eventsByType: unknown; className?: string }) {
  const flags = browserIntegrityFlags(eventsByType);
  const cameraOff = flags.some((flag) => flag.type === "CAMERA_DENIED");
  return (
    <div data-testid="integrity-flags" className={cn("space-y-2", className)}>
      {flags.length === 0 ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">No browser or camera flags were recorded.</p>
      ) : (
        <ul className="space-y-2">
          {flags.map((flag) => (
            <li
              key={flag.type}
              data-testid={`integrity-flag-${flag.type}`}
              className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 py-2 text-[13px] text-[var(--color-text-primary)]"
            >
              <span>{flag.label}</span>
              <span className="font-semibold tabular-nums">{flag.count}</span>
            </li>
          ))}
        </ul>
      )}
      {cameraOff && <p className="text-[13px] text-[var(--color-text-secondary)]">{CAMERA_OFF_NOTE}</p>}
    </div>
  );
}
