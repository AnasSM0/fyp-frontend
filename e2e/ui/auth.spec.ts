import { expect, test } from "@playwright/test";
import { contrast, expectCleanScreen, setTheme } from "./helpers";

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

for (const theme of ["light", "dark"] as const) {
  test(`role switch is readable ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto("/login");
    const selected = page.getByRole("button", { name: "Candidate", exact: true });
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    const colors = await selected.evaluate((el) => {
      let bg = "";
      for (let node: Element | null = el; node; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor;
        if (value && !/rgba\(.*,\s*0\)$/.test(value) && value !== "transparent") {
          bg = value;
          break;
        }
      }
      return { fg: getComputedStyle(el).color, bg };
    });
    expect(contrast(colors.fg, colors.bg)).toBeGreaterThanOrEqual(4.5);
  });
}

test("recruiter link preselects the recruiter role", async ({ page }) => {
  await page.goto("/login?role=recruiter");
  await expect(page.getByRole("button", { name: "Recruiter", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/signup?role=recruiter");
  await expect(page.getByRole("radio", { name: /Recruiter/ })).toBeChecked();
});

test("demo fallback shows no developer notice", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Candidate demo" }).click();
  await page.waitForTimeout(400);
  await expect(page.getByText(/Backend unavailable|demo mode/i)).toHaveCount(0);
  await page.waitForURL(/\/dashboard\/student/);
});
