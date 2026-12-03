import { expect, test } from "@playwright/test";
import { demoLogin, expectCleanScreen, setTheme } from "./helpers";

test.beforeEach(async ({ page }) => {
  await setTheme(page, "light");
  await demoLogin(page, "candidate");
});

test("sidebar", async ({ page }) => {
  const aside = page.locator("aside");
  await expect(aside).toBeVisible();
  expect(Math.round((await aside.boundingBox())!.width)).toBe(248);
  await expect(page.locator('aside a[href="/dashboard/student/requests"]')).toBeVisible();
  expect(await aside.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(245, 245, 247)");
  const active = aside.getByRole("link", { name: "Dashboard", exact: true });
  expect(await active.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
});

test("glass header", async ({ page }) => {
  const header = page.locator("header").first();
  expect(await header.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain("blur");
});

test("sign out", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
});

test("mobile nav", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: /menu|navigation/i }).first().click();
  await expect(page.getByRole("link", { name: "Recruiter Requests" }).last()).toBeVisible();
  await page.keyboard.press("Escape");
  await expectCleanScreen(page);
});
