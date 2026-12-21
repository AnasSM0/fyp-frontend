import { expect, Page, test } from "@playwright/test";
import { contrast, demoLogin, expectCleanScreen, setTheme } from "./helpers";

// No stored theme: the app opens in its default dark theme.
test.beforeEach(async ({ page }) => {
  await demoLogin(page, "candidate");
});

async function activeLinkContrast(page: Page) {
  const active = page.locator("aside").getByRole("link", { name: "Dashboard", exact: true });
  const [color, background] = await active.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.color, style.backgroundColor];
  });
  return { background, ratio: contrast(color, background) };
}

test("sidebar", async ({ page }) => {
  const aside = page.locator("aside");
  await expect(aside).toBeVisible();
  expect(Math.round((await aside.boundingBox())!.width)).toBe(208);
  await expect(page.locator('aside a[href="/dashboard/student/requests"]')).toBeVisible();
  expect(await aside.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(12, 12, 15)");
  const { background, ratio } = await activeLinkContrast(page);
  expect(background).toBe("rgb(28, 28, 33)");
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test("active link is readable in light theme", async ({ page }) => {
  await setTheme(page, "light");
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  const { ratio } = await activeLinkContrast(page);
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test("solid header", async ({ page }) => {
  const header = page.locator("header").first();
  const [backdrop, border, background, borderColor] = await header.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.backdropFilter, style.borderBottomWidth, style.backgroundColor, style.borderBottomColor];
  });
  expect(backdrop).toBe("none");
  expect(border).toBe("1px");
  // Fully opaque fill and a visible hairline: no see-through bar, no border that only appears on scroll.
  const alpha = (value: string) => {
    const parts = value.match(/rgba?\(([^)]+)\)/)![1].split(/[ ,/]+/).filter(Boolean);
    return parts.length > 3 ? Number(parts[3]) : 1;
  };
  expect(alpha(background), `header background ${background}`).toBe(1);
  expect(borderColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(alpha(borderColor), `header border ${borderColor}`).toBeGreaterThan(0);
});

test("ctrl k focuses search", async ({ page }) => {
  await expect(page.locator("aside input[type=search]")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator("aside input[type=search]")).toBeFocused();
});

test("clean in both themes at 390 and 1280", async ({ page }) => {
  await expectCleanScreen(page, { width: 1280 });
  await expectCleanScreen(page, { width: 390 });
  await setTheme(page, "light");
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expectCleanScreen(page, { width: 1280 });
  await expectCleanScreen(page, { width: 390 });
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
