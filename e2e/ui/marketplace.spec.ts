import { expect, test } from "@playwright/test";
import { backendAvailable, demoLogin, expectCleanScreen, expectRealBackend, setTheme } from "./helpers";

for (const theme of ["light", "dark"] as const) {
  test(`student requests ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await demoLogin(page, "candidate");
    await page.goto("/dashboard/student/requests");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const filters = page.locator("main button[aria-pressed]");
    expect(await filters.count()).toBeGreaterThan(1);
    await page.waitForTimeout(1000);
    await expectCleanScreen(page, { width: 1440 });
    await expectCleanScreen(page, { width: 375 });
  });
}

for (const path of ["/dashboard/company/search", "/dashboard/company/offers"]) {
  test(`recruiter page renders cleanly offline ${path}`, async ({ page }) => {
    await setTheme(page, "light");
    await demoLogin(page, "recruiter");
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(1000);
    await expectCleanScreen(page, { width: 1440 });
    await expectCleanScreen(page, { width: 375 });
  });
}

test("recruiter screens with data", async ({ page }) => {
  test.skip(!(await backendAvailable()), "recruiter data needs the HirdUp API");
  await demoLogin(page, "recruiter");
  await page.goto("/dashboard/company/search");
  await expectRealBackend(page);
  await page.getByPlaceholder("e.g. AI ML FastAPI RAG").fill("backend developer");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("link", { name: /Open Profile/ }).first()).toBeVisible({ timeout: 60_000 });
  await expectCleanScreen(page, { width: 1440 });
  await page.getByRole("link", { name: /Open Profile/ }).first().click();
  await expect(page.getByText("Verified Insights")).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
  await page.getByRole("button", { name: "Invite to Interview" }).click();
  await expect(page.getByLabel("Salary from")).toBeVisible();
  await expect(page.getByLabel("Role / title")).toBeVisible();
  await page.getByRole("button", { name: "Close invite composer" }).click();
  await page.goto("/dashboard/company/offers");
  await expect(page.getByRole("button", { name: /^Accepted/ })).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
});
