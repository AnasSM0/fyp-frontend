import { expect, test } from "@playwright/test";
import { backendAvailable, demoLogin, expectCleanScreen, setTheme } from "./helpers";

for (const theme of ["light", "dark"] as const) {
  test(`results clean ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await demoLogin(page, "candidate");
    await page.goto("/dashboard/student/results");
    await expect(page.locator("main h1, main h2").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expectCleanScreen(page, { width: 1440 });
    await expectCleanScreen(page, { width: 375 });
  });
}

test("report text intact", async ({ page }) => {
  test.skip(!(await backendAvailable()), "a real report needs the HirdUp API");
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/results");
  await expect(page.getByText(/You scored/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Communication & confidence").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Publish Profile|Profile Published/ }).first()).toBeVisible();
});
