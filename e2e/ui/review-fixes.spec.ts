import { expect, test } from "@playwright/test";
import { demoLogin, passCameraConsent, setTheme } from "./helpers";

test.beforeEach(async ({ page }) => {
  await setTheme(page, "light");
  await demoLogin(page, "candidate");
});

test("phone drawer fills the screen height", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  const box = await page.getByRole("dialog", { name: "Navigation" }).boundingBox();
  expect(box!.height).toBeGreaterThan(700);
});

test("notification panel stays on screen on phones", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: /notifications/i }).click();
  const box = await page.locator("#notification-panel").boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
});

test("results sections are visible without scrolling into view", async ({ page }) => {
  await page.goto("/dashboard/student/results");
  await expect(page.getByText("What your score means")).toBeAttached();
  const hidden = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main *")).filter((el) => el.style.opacity !== "" && Number(el.style.opacity) < 1).length
  );
  expect(hidden).toBe(0);
});

test("interview timer keeps its QA hook", async ({ page }) => {
  await page.goto("/dashboard/student/interview");
  await passCameraConsent(page);
  await expect(page.locator("header .font-mono").first()).toHaveText(/\d{2}:\d{2}/, { timeout: 60_000 });
});
