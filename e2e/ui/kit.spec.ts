import { expect, test } from "@playwright/test";
import { expectCleanScreen } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/dev/kit");
});

test("buttons are pills with press feedback", async ({ page }) => {
  const primary = page.locator('[data-ui="button"][data-variant="primary"]').first();
  await expect(primary).toBeVisible();
  const style = await primary.evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: parseFloat(s.borderTopLeftRadius), height: el.getBoundingClientRect().height, transition: s.transitionProperty, bg: s.backgroundColor };
  });
  expect(style.radius >= 9999 || Math.abs(style.radius - style.height / 2) < 1).toBe(true);
  expect(style.transition).toContain("transform");
  expect(style.bg).toBe("rgb(91, 59, 232)");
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

test("glass bar", async ({ page }) => {
  const bar = page.locator(".glass").first();
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain("blur");
  const hasReducedTransparencyRule = await page.evaluate(() => {
    const walk = (rules: CSSRuleList): boolean =>
      Array.from(rules).some((rule) => {
        if (rule instanceof CSSMediaRule && rule.conditionText.includes("prefers-reduced-transparency")) {
          return Array.from(rule.cssRules).some((inner) => inner.cssText.includes(".glass"));
        }
        return "cssRules" in rule && (rule as CSSGroupingRule).cssRules ? walk((rule as CSSGroupingRule).cssRules) : false;
      });
    return Array.from(document.styleSheets).some((sheet) => {
      try {
        return walk(sheet.cssRules);
      } catch {
        return false;
      }
    });
  });
  expect(hasReducedTransparencyRule).toBe(true);
});

test("kit page is clean", async ({ page }) => {
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});
