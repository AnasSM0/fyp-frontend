import { expect, test } from "@playwright/test";
import { backendAvailable, demoLogin, expectCleanScreen, expectRealBackend, setTheme } from "./helpers";

for (const theme of ["light", "dark"] as const) {
  test(`student home ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await demoLogin(page, "candidate");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expectCleanScreen(page, { width: 1440 });
    await expectCleanScreen(page, { width: 375 });
    if (theme === "dark") {
      const link = page.getByRole("link", { name: "View all" });
      expect(await link.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(139, 116, 247)");
    }
  });
}

test("student home uses the kit", async ({ page }) => {
  await setTheme(page, "light");
  await demoLogin(page, "candidate");
  const primary = page.locator('main [data-ui="button"][data-variant="primary"]').first();
  await expect(primary).toBeVisible();
  const cardRadius = await page
    .locator("main")
    .getByText("Marketplace readiness")
    .evaluate((el) => {
      let node: HTMLElement | null = el as HTMLElement;
      while (node && parseFloat(getComputedStyle(node).borderTopLeftRadius) === 0) node = node.parentElement;
      return node ? getComputedStyle(node).borderTopLeftRadius : "0px";
    });
  expect(cardRadius).toBe("18px");
});

test("visibility", async ({ page }) => {
  await setTheme(page, "light");
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/visibility");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("visibility anonymity switch", async ({ page }) => {
  test.skip(!(await backendAvailable()), "the anonymity switch loads the profile from the HirdUp API");
  await demoLogin(page, "candidate");
  await page.goto("/dashboard/student/visibility");
  await expectRealBackend(page);
  await expect(page.getByRole("switch").first()).toBeVisible();
});

test("recruiter home", async ({ page }) => {
  test.skip(!(await backendAvailable()), "needs the HirdUp API for recruiter data");
  await demoLogin(page, "recruiter");
  await expectRealBackend(page);
  await expect(page.getByText("Recommended verified talent")).toBeVisible();
  await expect(page.getByPlaceholder("e.g. AI ML FastAPI RAG")).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });
});
