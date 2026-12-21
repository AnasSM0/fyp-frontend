import { expect, test } from "@playwright/test";
import { contrast, expectCleanScreen, setTheme } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/dev/kit");
});

test("buttons are 6px with press feedback", async ({ page }) => {
  await setTheme(page, "light");
  await page.goto("/dev/kit");
  const primary = page.locator('[data-ui="button"][data-variant="primary"]').first();
  const s = await primary.evaluate((el) => {
    const c = getComputedStyle(el);
    return { r: parseFloat(c.borderTopLeftRadius), h: el.getBoundingClientRect().height, t: c.transitionProperty, bg: c.backgroundColor };
  });
  expect(s.r).toBe(6);
  expect(s.h).toBe(30);
  expect(s.t).toContain("transform");
  expect(s.bg).toBe("rgb(102, 86, 208)");
});

test("focus ring is visible", async ({ page }) => {
  const primary = page.locator('[data-ui="button"][data-variant="primary"]').first();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await primary.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(primary).toBeFocused();
  expect(await primary.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
});

test("field links label and error", async ({ page }) => {
  const input = page.getByLabel("Email address");
  await expect(input).toBeVisible();
  const error = page.getByRole("alert").filter({ hasText: "Enter a valid email" });
  await expect(error).toBeVisible();
  const errorId = await error.getAttribute("id");
  expect(errorId).toBeTruthy();
  expect(await input.getAttribute("aria-describedby")).toContain(errorId!);
  await expect(input).toHaveAttribute("aria-invalid", "true");
});

test("segmented control", async ({ page }) => {
  const accepted = page.getByRole("button", { name: "Accepted (2)" });
  const pending = page.getByRole("button", { name: "Pending (3)" });
  await accepted.click();
  await expect(accepted).toHaveAttribute("aria-pressed", "true");
  await expect(pending).toHaveAttribute("aria-pressed", "false");
});

test("selected segment is readable in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await page.goto("/dev/kit");
    const on = page.getByRole("button", { name: "Pending (3)" });
    const [fg, bg] = await on.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    expect(fg).not.toBe(bg);
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  }
});

test("mark ticks and status glyphs are named", async ({ page }) => {
  await expect(page.getByRole("img", { name: "79 out of 100" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Not marked" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Published" }).first()).toBeVisible();
});

test("states", async ({ page }) => {
  await expect(page.getByText("No requests yet. Publish your profile so recruiters can find you.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("kit is clean in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await page.goto("/dev/kit");
    await expectCleanScreen(page);
    await expectCleanScreen(page, { width: 390 });
  }
});

test("slash focuses search but types in fields", async ({ page }) => {
  const search = page.getByLabel("Search the kit");
  await page.locator("body").press("/");
  await expect(search).toBeFocused();
  const email = page.getByLabel("Email address");
  await email.click();
  await email.press("End");
  await page.keyboard.type("/a");
  await expect(email).toHaveValue(/\/a$/);
  await expect(search).not.toBeFocused();
});
