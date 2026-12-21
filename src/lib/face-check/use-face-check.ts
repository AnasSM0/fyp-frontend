"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { IntegrityEventType } from "@/lib/api/types";
import {
  createFaceTracker,
  primaryFaces,
  yawRatioFromKeypoints,
  type FaceFlag,
  type FaceFlagType,
  type FaceStatus,
  type FaceTracker,
} from "./face-tracker";

/**
 * The interview's camera face check. Everything stays in the browser: frames go
 * from the <video> element to MediaPipe's on-device face detector and only the
 * resulting events (type, duration, a reason or a face count) reach the API.
 */

export type CameraState = "consent" | "starting" | "on" | "off";
export type CameraOffReason = "declined" | "denied" | "no_device" | "in_use" | "model_failed" | "stopped";

export interface FaceCheck {
  cameraState: CameraState;
  status: FaceStatus | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  turnOn(): Promise<void>;
  decline(): void;
  /**
   * Stops detection while the final report is graded: open spells are recorded, the
   * detection loop and the tracker are dropped, the stream is kept. Nothing is recorded
   * and no notice shows until `resume()`.
   */
  pause(): void;
  /** Restarts detection with a new tracker (the finish failed and the candidate stays). */
  resume(): void;
}

type RecordIntegrityEvent = (type: IntegrityEventType, details?: Record<string, unknown>, durationMs?: number) => void;

export interface FaceCheckOptions {
  enabled: boolean;
  record: RecordIntegrityEvent;
  /** `keepalive` is passed when the page is going away (pagehide). */
  flush: (options?: { keepalive?: boolean }) => Promise<void>;
  onNotice: (message: string) => void;
}

const DETECT_INTERVAL_MS = 1000;
const MODEL_LOAD_TIMEOUT_MS = 15_000;
const WASM_PATH = "/mediapipe/wasm";
const MODEL_PATH = "/mediapipe/models/blaze_face_short_range.tflite";

export const CAMERA_OFF_NOTICE = "Camera is off. This has been recorded.";
export const FACE_FLAG_NOTICE: Record<FaceFlagType, string> = {
  NO_FACE_DETECTED: "No face detected for a few seconds. This has been recorded.",
  MULTIPLE_FACES_DETECTED: "More than one face detected. This has been recorded.",
  FACE_AWAY: "Facing away from the screen. This has been recorded.",
};

interface Detector {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): {
    detections: Array<{ keypoints: Array<{ x: number; y: number }> }>;
  };
  close(): void;
}

class CameraError extends Error {
  constructor(readonly reason: CameraOffReason) {
    super(reason);
  }
}

function reasonForMediaError(error: unknown): CameraOffReason {
  if (error instanceof CameraError) return error.reason;
  const name = typeof error === "object" && error !== null && "name" in error ? String(error.name) : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
    case "NotSupportedError":
      return "no_device";
    default:
      // NotReadableError, AbortError and anything else: a camera that could not start.
      return "in_use";
  }
}

async function loadDetector(): Promise<Detector> {
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
  const create = (delegate: "GPU" | "CPU") =>
    vision.FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate },
      runningMode: "VIDEO",
    });
  try {
    return await create("GPU");
  } catch {
    return await create("CPU");
  }
}

/** The detector, or a rejection after `ms`; a detector that arrives too late is closed. */
function loadDetectorWithin(ms: number): Promise<Detector> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      settled = true;
      reject(new Error("face model load timed out"));
    }, ms);
    loadDetector().then(
      (detector) => {
        if (settled) {
          detector.close();
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        resolve(detector);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export function useFaceCheck({ enabled, record, flush, onNotice }: FaceCheckOptions): FaceCheck {
  const [cameraState, setCameraState] = useState<CameraState>("consent");
  const [status, setStatus] = useState<FaceStatus | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<Detector | null>(null);
  const trackerRef = useRef<FaceTracker | null>(null);
  const timerRef = useRef<number | null>(null);
  // Each start gets a number; a newer start, a decline, a stop or unmount makes older ones give up.
  const attemptRef = useRef(0);
  // The attempt still waiting on getUserMedia or the model. Busy only while it is the current
  // attempt, so a decline during a start that never settles frees "Turn camera back on".
  const inFlightRef = useRef<number | null>(null);
  // Set by pause() while the final report is graded: no detection, no event, no notice.
  const pausedRef = useRef(false);
  // A camera that went off while paused, recorded by resume() if the candidate stays.
  const pendingOffRef = useRef<CameraOffReason | null>(null);
  const enabledRef = useRef(enabled);
  const recordRef = useRef(record);
  const flushRef = useRef(flush);
  const noticeRef = useRef(onNotice);

  useEffect(() => {
    enabledRef.current = enabled;
    recordRef.current = record;
    flushRef.current = flush;
    noticeRef.current = onNotice;
  }, [enabled, record, flush, onNotice]);

  const recordFlags = useCallback((flags: FaceFlag[]) => {
    for (const flag of flags) recordRef.current(flag.type, flag.details, flag.durationMs);
  }, []);

  const closeOpenSpells = useCallback(() => {
    const tracker = trackerRef.current;
    if (tracker) recordFlags(tracker.close(Date.now()));
  }, [recordFlags]);

  /** Stops the stream and the detection loop; keeps the loaded detector for a restart. */
  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    trackerRef.current = null;
  }, []);

  const goOff = useCallback(
    (reason: CameraOffReason) => {
      // While paused nothing is recorded or shown; resume() records it if the candidate stays.
      if (pausedRef.current) {
        pendingOffRef.current = reason;
        return;
      }
      closeOpenSpells();
      stopCamera();
      recordRef.current("CAMERA_DENIED", { reason });
      setCameraState("off");
      setStatus(null);
      noticeRef.current(CAMERA_OFF_NOTICE);
    },
    [closeOpenSpells, stopCamera]
  );

  const detectOnce = useCallback(() => {
    if (pausedRef.current) return;
    const video = videoRef.current;
    const detector = detectorRef.current;
    const tracker = trackerRef.current;
    if (!video || !detector || !tracker) return;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    let detections: Array<{
      keypoints: Array<{ x: number; y: number }>;
      boundingBox?: { width: number; height: number };
    }>;
    try {
      detections = detector.detectForVideo(video, performance.now()).detections;
    } catch {
      // A failed frame is skipped, never counted as "no face".
      return;
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    // Keypoints are normalised to the frame; scale to pixels so the yaw ratio is not skewed by the aspect ratio.
    // Ignore small faces (people standing behind the candidate); only the main face(s) count.
    const kept = primaryFaces(detections);
    const yawRatio =
      kept.length === 1
        ? yawRatioFromKeypoints(kept[0].keypoints.map((point) => ({ x: point.x * width, y: point.y * height })))
        : null;
    const step = tracker.observe({ faces: kept.length, yawRatio }, Date.now());
    setStatus(step.status);
    if (step.flagStarted) noticeRef.current(FACE_FLAG_NOTICE[step.flagStarted]);
    recordFlags(step.completed);
  }, [recordFlags]);

  const turnOn = useCallback(async () => {
    if (!enabledRef.current || pausedRef.current || inFlightRef.current === attemptRef.current || streamRef.current) return;
    const attempt = ++attemptRef.current;
    inFlightRef.current = attempt;
    const current = () => attempt === attemptRef.current;
    setCameraState("starting");
    setStatus(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("no_device");
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (!detectorRef.current) {
        try {
          const detector = await loadDetectorWithin(MODEL_LOAD_TIMEOUT_MS);
          if (!current()) {
            detector.close();
            return;
          }
          detectorRef.current = detector;
        } catch {
          throw new CameraError("model_failed");
        }
      }
      const track = stream.getVideoTracks()[0];
      track?.addEventListener("ended", () => {
        if (streamRef.current === stream) goOff("stopped");
      });
      // `ended` does not replay: a camera that stopped while the model loaded (unplugged, taken
      // by another app) would otherwise leave detection running on its last frame. The camera
      // did start (getUserMedia resolved), so this is a stop, like the listener above. If an
      // `ended` event is still queued, the listener's stream check makes it a no-op.
      if (track?.readyState === "ended") {
        goOff("stopped");
        return;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
      // A start that settles while paused leaves the loop to resume().
      if (!pausedRef.current) {
        trackerRef.current = createFaceTracker();
        timerRef.current = window.setInterval(detectOnce, DETECT_INTERVAL_MS);
      }
      setCameraState("on");
    } catch (error) {
      if (!current()) return;
      goOff(reasonForMediaError(error));
    } finally {
      if (inFlightRef.current === attempt) inFlightRef.current = null;
    }
  }, [detectOnce, goOff]);

  // Also allowed while a start is pending: getUserMedia may never settle (an ignored
  // permission prompt, a hung driver), and the candidate must never be stuck on it.
  const decline = useCallback(() => {
    if (!enabledRef.current) return;
    attemptRef.current += 1;
    stopCamera();
    recordRef.current("CAMERA_DENIED", { reason: "declined" });
    setCameraState("off");
    setStatus(null);
  }, [stopCamera]);

  const pause = useCallback(() => {
    if (pausedRef.current) return;
    closeOpenSpells();
    pausedRef.current = true;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    trackerRef.current = null;
  }, [closeOpenSpells]);

  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    const pendingOff = pendingOffRef.current;
    pendingOffRef.current = null;
    if (pendingOff) {
      goOff(pendingOff);
      return;
    }
    const stream = streamRef.current;
    if (!stream || !detectorRef.current) return;
    if (stream.getVideoTracks().some((track) => track.readyState === "ended")) {
      // The camera stopped during grading; the candidate is still here, so record it now.
      goOff("stopped");
      return;
    }
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    trackerRef.current = createFaceTracker();
    timerRef.current = window.setInterval(detectOnce, DETECT_INTERVAL_MS);
  }, [detectOnce, goOff]);

  // The video element can mount after the stream arrives (or remount): attach it then.
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (cameraState !== "on" || !video || !stream || video.srcObject === stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
  }, [cameraState]);

  // Leaving backend mode (demo fallback) turns everything off without recording.
  useEffect(() => {
    if (enabled) return;
    attemptRef.current += 1;
    pausedRef.current = false;
    pendingOffRef.current = null;
    stopCamera();
    setCameraState("consent");
    setStatus(null);
  }, [enabled, stopCamera]);

  // A full page load (typing a URL, closing the tab) skips React's unmount, so open
  // spells are closed and the queue is sent here, with keepalive so the request outlives the page.
  useEffect(() => {
    const onPageHide = () => {
      const tracker = trackerRef.current;
      if (tracker) recordFlags(tracker.close(Date.now()));
      // Always flush: a queued "camera off" must not wait for a batch timer the page will not live to see.
      void flushRef.current({ keepalive: true });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [recordFlags]);

  // Unmount (in-app navigation, finishing): record open spells, send them, release the camera.
  useEffect(() => {
    return () => {
      attemptRef.current += 1;
      const tracker = trackerRef.current;
      if (tracker) recordFlags(tracker.close(Date.now()));
      void flushRef.current();
      stopCamera();
      detectorRef.current?.close();
      detectorRef.current = null;
    };
  }, [recordFlags, stopCamera]);

  return { cameraState, status, videoRef, turnOn, decline, pause, resume };
}
