import { expect, test } from "@playwright/test";
import {
  createFaceTracker,
  primaryFaces,
  yawRatioFromKeypoints,
  type FaceFlag,
  type FaceObservation,
} from "../../src/lib/face-check/face-tracker";

const FACE: FaceObservation = { faces: 1, yawRatio: 0 };
const NONE: FaceObservation = { faces: 0, yawRatio: null };
const TWO: FaceObservation = { faces: 2, yawRatio: 0 };
const AWAY: FaceObservation = { faces: 1, yawRatio: 0.6 };

function run(steps: Array<[FaceObservation, number]>) {
  const tracker = createFaceTracker();
  const completed: FaceFlag[] = [];
  const started: Array<{ type: string; at: number }> = [];
  for (const [obs, at] of steps) {
    const step = tracker.observe(obs, at);
    completed.push(...step.completed);
    if (step.flagStarted) started.push({ type: step.flagStarted, at });
  }
  return { tracker, completed, started };
}

test("six second absence gives one flag", () => {
  const { completed, started } = run([
    [FACE, 0],
    [NONE, 1000],
    [NONE, 2000],
    [NONE, 3000],
    [NONE, 4000],
    [NONE, 5000],
    [NONE, 6000],
    [FACE, 7000],
    [FACE, 8000],
  ]);
  expect(completed).toHaveLength(1);
  expect(completed[0].type).toBe("NO_FACE_DETECTED");
  expect(completed[0].durationMs).toBe(6000);
  expect(started).toEqual([{ type: "NO_FACE_DETECTED", at: 4000 }]);
});

test("two second glance gives nothing", () => {
  const { completed, started } = run([
    [FACE, 0],
    [NONE, 1000],
    [NONE, 2000],
    [FACE, 3000],
    [FACE, 4000],
  ]);
  expect(completed).toEqual([]);
  expect(started).toEqual([]);
});

test("brief reappearance does not split a spell", () => {
  const { completed } = run([
    [NONE, 1000],
    [NONE, 2000],
    [NONE, 3000],
    [NONE, 4000],
    [FACE, 5000],
    [NONE, 6000],
    [NONE, 7000],
    [NONE, 8000],
    [NONE, 9000],
    [FACE, 10000],
    [FACE, 11000],
  ]);
  expect(completed).toHaveLength(1);
  expect(completed[0].type).toBe("NO_FACE_DETECTED");
  expect(completed[0].durationMs).toBe(9000);
});

test("second face for three seconds", () => {
  const { completed } = run([
    [TWO, 1000],
    [TWO, 2000],
    [TWO, 3000],
    [FACE, 4000],
    [FACE, 5000],
  ]);
  expect(completed).toHaveLength(1);
  expect(completed[0].type).toBe("MULTIPLE_FACES_DETECTED");
  expect(completed[0].durationMs).toBe(3000);
  expect(completed[0].details.faces).toBe(2);
});

test("facing away for four seconds", () => {
  const { completed } = run([
    [AWAY, 1000],
    [AWAY, 2000],
    [AWAY, 3000],
    [AWAY, 4000],
    [FACE, 5000],
    [FACE, 6000],
  ]);
  expect(completed).toHaveLength(1);
  expect(completed[0].type).toBe("FACE_AWAY");
  expect(completed[0].durationMs).toBe(4000);
});

test("close emits an open spell", () => {
  const { tracker, completed } = run([
    [NONE, 1000],
    [NONE, 2000],
    [NONE, 3000],
    [NONE, 4000],
    [NONE, 5000],
  ]);
  expect(completed).toEqual([]);
  const flags = tracker.close(6000);
  expect(flags).toHaveLength(1);
  expect(flags[0].type).toBe("NO_FACE_DETECTED");
  expect(flags[0].durationMs).toBe(5000);
  expect(tracker.close(7000)).toEqual([]);
});

test("gap ends spell", () => {
  const { completed, started } = run([
    [NONE, 1000],
    [NONE, 2000],
    [NONE, 20000],
    [NONE, 21000],
    [NONE, 22000],
    [NONE, 23000],
    [FACE, 24000],
    [FACE, 25000],
  ]);
  expect(completed).toHaveLength(1);
  expect(completed[0].type).toBe("NO_FACE_DETECTED");
  expect(completed[0].durationMs).toBe(4000);
  expect(started).toEqual([{ type: "NO_FACE_DETECTED", at: 23000 }]);
});

test("yaw ratio", () => {
  const frontal = [
    { x: 0.4, y: 0.4 },
    { x: 0.6, y: 0.4 },
    { x: 0.5, y: 0.5 },
  ];
  expect(Math.abs(yawRatioFromKeypoints(frontal)!)).toBeLessThan(0.1);
  const turned = [
    { x: 0.4, y: 0.4 },
    { x: 0.6, y: 0.4 },
    { x: 0.5 + 0.6 * 0.2, y: 0.5 },
  ];
  expect(Math.abs(yawRatioFromKeypoints(turned)!)).toBeGreaterThan(0.35);
  expect(yawRatioFromKeypoints(frontal.slice(0, 2))).toBeNull();
});

const box = (width: number, height: number) => ({ boundingBox: { width, height } });

test("primaryFaces: small background face is ignored", () => {
  expect(primaryFaces([box(200, 200), box(100, 100)])).toHaveLength(1);
});

test("primaryFaces: similar face beside is kept", () => {
  expect(primaryFaces([box(200, 200), box(150, 150)])).toHaveLength(2);
});

test("primaryFaces: exactly 40% is kept", () => {
  expect(primaryFaces([box(100, 100), box(100, 40)])).toHaveLength(2);
});

test("primaryFaces: no detections", () => {
  expect(primaryFaces([])).toEqual([]);
});

test("primaryFaces: largest first", () => {
  const out = primaryFaces([box(150, 150), box(200, 200)]);
  expect(out.map((d) => d.boundingBox.width)).toEqual([200, 150]);
});

test("primaryFaces: detections without a box are kept", () => {
  expect(primaryFaces([box(200, 200), {}])).toHaveLength(2);
});
