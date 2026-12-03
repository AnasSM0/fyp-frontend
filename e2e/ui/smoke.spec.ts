import { expect, test } from "@playwright/test";
import { demoLogin } from "./helpers";

test("landing loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toContainText("Stop applying.");
});

test("candidate demo login", async ({ page }) => {
  await demoLogin(page, "candidate");
  await expect(page).toHaveURL(/\/dashboard\/student$/);
});
