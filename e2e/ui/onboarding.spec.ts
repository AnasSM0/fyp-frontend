import { expect, test } from "@playwright/test";
import { demoLogin, expectCleanScreen, setTheme } from "./helpers";

test.beforeEach(async ({ page }) => {
  await setTheme(page, "light");
  await demoLogin(page, "candidate");
  await page.goto("/onboarding");
});

test("choice step", async ({ page }) => {
  await expect(page.getByRole("button", { name: /Enter Details Manually/ })).toBeVisible();
  await expect(page.getByText(/Step \d+ of \d+/).first()).toBeVisible();
  await expectCleanScreen(page, { width: 390 });
});

test("manual path", async ({ page }) => {
  await page.getByRole("button", { name: /Enter Details Manually/ }).click();
  await expect(page.getByLabel("Full name")).toBeVisible();
});

test("clean", async ({ page }) => {
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("clean after choosing manual entry", async ({ page }) => {
  await page.getByRole("button", { name: /Enter Details Manually/ }).click();
  await expect(page.getByLabel("Full name")).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});
