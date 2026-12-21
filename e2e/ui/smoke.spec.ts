import { expect, test } from "@playwright/test";
import { demoLogin } from "./helpers";

test("landing loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toContainText("Technical interviews");
});

test("candidate demo login", async ({ page }) => {
  await demoLogin(page, "candidate");
  await expect(page).toHaveURL(/\/dashboard\/student$/);
});

// Run on the normal (non-booth) dev server: NEXT_PUBLIC_BOOTH_MODE is off there.
test("booth pages are hidden when booth mode is off", async ({ page }) => {
  const response = await page.goto("/booth");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Get interviewed by AI. Then hire yourself." })).toHaveCount(0);
});

test("booth board is hidden when booth mode is off", async ({ page }) => {
  const response = await page.goto("/booth/board");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("visitors today")).toHaveCount(0);
});
