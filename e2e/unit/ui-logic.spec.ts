import { expect, test } from "@playwright/test";
import { markTicksFilled, scoreBand } from "../../src/lib/ui/score";
import { friendlyError } from "../../src/lib/ui/friendly-error";
import { isTypingTarget } from "../../src/lib/ui/shortcuts";

test("ticks follow the /100 score", () => {
  expect(markTicksFilled(79)).toBe(8);
  expect(markTicksFilled(65)).toBe(7);
  expect(markTicksFilled(0)).toBe(0);
  expect(markTicksFilled(100)).toBe(10);
  expect(markTicksFilled(140)).toBe(10);
  expect(markTicksFilled(null)).toBe(0);
  expect(markTicksFilled(Number.NaN)).toBe(0);
});

test("bands match the app thresholds", () => {
  expect(scoreBand(44).name).toBe("Insufficient");
  expect(scoreBand(45).name).toBe("Needs Work");
  expect(scoreBand(65).name).toBe("Adequate");
  expect(scoreBand(82)).toEqual({ name: "Strong", floor: 80, next: 90 });
  expect(scoreBand(90)).toEqual({ name: "Excellent", floor: 90, next: null });
});

test("network failures read plainly", () => {
  expect(friendlyError(new TypeError("Failed to fetch"))).toBe(
    "Couldn't reach HirdUp. Check the backend is running, then retry."
  );
  expect(friendlyError(new Error("Session expired. Sign in again."))).toBe("Session expired. Sign in again.");
  expect(friendlyError(undefined)).toBe("Something went wrong. Try again.");
});

test("typing targets are recognised", () => {
  const fake = (tagName: string, isContentEditable = false, closestHit: object | null = null) =>
    ({ tagName, isContentEditable, closest: () => closestHit }) as unknown as EventTarget;
  expect(isTypingTarget(fake("TEXTAREA"))).toBe(true);
  expect(isTypingTarget(fake("INPUT"))).toBe(true);
  expect(isTypingTarget(fake("SELECT"))).toBe(true);
  expect(isTypingTarget(fake("DIV", true))).toBe(true);
  expect(isTypingTarget(fake("DIV", false, {}))).toBe(true);
  expect(isTypingTarget(fake("BUTTON"))).toBe(false);
  expect(isTypingTarget(null)).toBe(false);
});
