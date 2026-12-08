/**
 * Pure state machine turning per-frame face detections into integrity flags.
 * No React, DOM or MediaPipe imports so it can be unit-tested in Node.
 */

export interface FaceThresholds {
  noFaceMs: number;
  multipleFacesMs: number;
  facingAwayMs: number;
  graceMs: number;
  maxGapMs: number;
  yawAwayRatio: number;
}

export const FACE_THRESHOLDS: FaceThresholds = {
  noFaceMs: 3000,
  multipleFacesMs: 2000,
  facingAwayMs: 3000,
  graceMs: 1000,
  maxGapMs: 5000,
  yawAwayRatio: 0.35,
};

export type FaceStatus = "face" | "no_face" | "multiple_faces" | "facing_away";
export type FaceFlagType =
  | "NO_FACE_DETECTED"
  | "MULTIPLE_FACES_DETECTED"
  | "FACE_AWAY";

export interface FaceObservation {
  faces: number;
  yawRatio: number | null;
}

export interface FaceFlag {
  type: FaceFlagType;
  durationMs: number;
  details: Record<string, number>;
}

export interface FaceTrackerStep {
  status: FaceStatus;
  flagStarted: FaceFlagType | null;
  completed: FaceFlag[];
}

export interface FaceTracker {
  observe(observation: FaceObservation, nowMs: number): FaceTrackerStep;
  close(nowMs: number): FaceFlag[];
}

type SpellStatus = Exclude<FaceStatus, "face">;

interface Spell {
  status: SpellStatus;
  startMs: number;
  maxFaces: number;
  flagged: boolean;
}

interface Pending {
  status: FaceStatus;
  firstMs: number;
  maxFaces: number;
}

const FLAG_TYPE: Record<SpellStatus, FaceFlagType> = {
  no_face: "NO_FACE_DETECTED",
  multiple_faces: "MULTIPLE_FACES_DETECTED",
  facing_away: "FACE_AWAY",
};

function thresholdFor(status: SpellStatus, t: FaceThresholds): number {
  switch (status) {
    case "no_face":
      return t.noFaceMs;
    case "multiple_faces":
      return t.multipleFacesMs;
    case "facing_away":
      return t.facingAwayMs;
  }
}

export function statusFor(
  observation: FaceObservation,
  thresholds: FaceThresholds = FACE_THRESHOLDS,
): FaceStatus {
  if (observation.faces <= 0) return "no_face";
  if (observation.faces >= 2) return "multiple_faces";
  if (
    observation.yawRatio !== null &&
    Math.abs(observation.yawRatio) > thresholds.yawAwayRatio
  ) {
    return "facing_away";
  }
  return "face";
}

/** BlazeFace keypoint order: 0 right eye, 1 left eye, 2 nose tip. */
export function yawRatioFromKeypoints(
  keypoints: ReadonlyArray<{ x: number; y: number }>,
): number | null {
  if (keypoints.length < 3) return null;
  const [rightEye, leftEye, nose] = keypoints;
  const eyeDistance = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
  if (!(eyeDistance > 0)) return null;
  const midX = (rightEye.x + leftEye.x) / 2;
  return (nose.x - midX) / eyeDistance;
}

/**
 * Keeps the faces that are at least `minAreaRatio` of the largest face's box area, largest first.
 * Smaller faces are people in the background and are ignored. Detections without a box are kept.
 */
export function primaryFaces<
  T extends { boundingBox?: { width: number; height: number } },
>(detections: T[], minAreaRatio = 0.4): T[] {
  const area = (d: T) =>
    d.boundingBox ? d.boundingBox.width * d.boundingBox.height : 0;
  const sorted = [...detections].sort((a, b) => area(b) - area(a));
  if (sorted.length === 0) return sorted;
  // Small epsilon so an exact-ratio box is not lost to floating-point error.
  const minArea = minAreaRatio * area(sorted[0]) - 1e-9;
  return sorted.filter((d) => !d.boundingBox || area(d) >= minArea);
}

export function createFaceTracker(
  overrides: Partial<FaceThresholds> = {},
): FaceTracker {
  const t: FaceThresholds = { ...FACE_THRESHOLDS, ...overrides };
  let spell: Spell | null = null;
  let pending: Pending | null = null;
  let lastMs: number | null = null;

  function finish(endMs: number): FaceFlag | null {
    const s = spell;
    spell = null;
    pending = null;
    if (!s) return null;
    const durationMs = endMs - s.startMs;
    if (durationMs < thresholdFor(s.status, t)) return null;
    return {
      type: FLAG_TYPE[s.status],
      durationMs,
      details: s.status === "multiple_faces" ? { faces: s.maxFaces } : {},
    };
  }

  return {
    observe(observation, nowMs) {
      const completed: FaceFlag[] = [];
      let flagStarted: FaceFlagType | null = null;

      if (lastMs !== null && nowMs - lastMs > t.maxGapMs) {
        const flag = finish(lastMs);
        if (flag) completed.push(flag);
      }
      lastMs = nowMs;

      const status = statusFor(observation, t);

      if (!spell) {
        if (status !== "face") {
          spell = {
            status,
            startMs: nowMs,
            maxFaces: observation.faces,
            flagged: false,
          };
        }
      } else if (status === spell.status) {
        pending = null;
        spell.maxFaces = Math.max(spell.maxFaces, observation.faces);
      } else {
        if (!pending || pending.status !== status) {
          pending = { status, firstMs: nowMs, maxFaces: observation.faces };
        } else {
          pending.maxFaces = Math.max(pending.maxFaces, observation.faces);
        }
        if (nowMs - pending.firstMs >= t.graceMs) {
          const next = pending;
          const flag = finish(next.firstMs);
          if (flag) completed.push(flag);
          if (next.status !== "face") {
            spell = {
              status: next.status,
              startMs: next.firstMs,
              maxFaces: next.maxFaces,
              flagged: false,
            };
          }
        }
      }

      if (
        spell &&
        !spell.flagged &&
        nowMs - spell.startMs >= thresholdFor(spell.status, t)
      ) {
        spell.flagged = true;
        flagStarted = FLAG_TYPE[spell.status];
      }

      return { status, flagStarted, completed };
    },

    close(nowMs) {
      const endMs =
        lastMs !== null && nowMs - lastMs > t.maxGapMs ? lastMs : nowMs;
      const flag = finish(endMs);
      lastMs = null;
      return flag ? [flag] : [];
    },
  };
}
