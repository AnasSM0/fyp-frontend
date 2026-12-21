import { expect, test } from "@playwright/test";
import { backendAvailable, demoLogin, expectCleanScreen, expectRealBackend, passCameraConsent, setTheme } from "./helpers";

for (const theme of ["light", "dark"] as const) {
  test(`prep ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await demoLogin(page, "candidate");
    await page.goto("/dashboard/student/interview/prep");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(1500); // let the prep state settle (loading, then ready or blocked)
    await expectCleanScreen(page, { width: 1440 });
    await expectCleanScreen(page, { width: 375 });
  });
}

test("interview screen", async ({ page }) => {
  test.skip(!(await backendAvailable()), "starting an assessment needs the HirdUp API");
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/interview/prep");
  await expectRealBackend(page);
  await expect(page.getByRole("button", { name: /Start Assessment|Continue Assessment/ }).first()).toBeVisible();
  await page.getByRole("button", { name: /Start Assessment|Continue Assessment/ }).first().click();
  await page.waitForURL(/\/dashboard\/student\/interview(\?|$)/, { timeout: 90_000 });
  await passCameraConsent(page);
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/Question \d+ of \d+/).first()).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
});

test("demo interview has no camera dialog", async ({ page }) => {
  const faceModel: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/mediapipe/")) faceModel.push(req.url());
  });
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/interview?mode=demo");
  await expect(page.locator('[data-interview-mode="demo"]')).toBeAttached({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Submit Answer" })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.getByRole("dialog", { name: "Camera check" })).toHaveCount(0);
  await expect(page.getByLabel("Camera self-view")).toHaveCount(0);
  expect(faceModel).toEqual([]);
});
