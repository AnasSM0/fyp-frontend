import { expect, test } from "@playwright/test";
import { expectCleanScreen, setTheme } from "./helpers";

test("login form intact", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Candidate demo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Recruiter demo" })).toBeVisible();
  await expect(page.getByText("James Dalton")).toHaveCount(0);
});

test("signup form intact", async ({ page }) => {
  await page.goto("/signup?role=candidate");
  await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
  await expect(page.locator('input[placeholder="Min. 8 characters"]')).toBeVisible();
});

for (const theme of ["light", "dark"] as const) {
  for (const path of ["/login", "/signup?role=candidate"]) {
    test(`clean ${path} ${theme}`, async ({ page }) => {
      await setTheme(page, theme);
      await page.goto(path);
      await expectCleanScreen(page, { width: 1440 });
      await expectCleanScreen(page, { width: 375 });
    });
  }
}
