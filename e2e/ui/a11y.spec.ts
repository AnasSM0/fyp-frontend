import { expect, test } from "@playwright/test";
import { demoLogin, passCameraConsent, setTheme } from "./helpers";

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("smooth scrolling is off", async ({ page }) => {
    await page.goto("/");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
  });

  test("counters show their final value immediately", async ({ page }) => {
    await demoLogin(page, "candidate");
    await page.goto("/dashboard/student/results");
    const counters = page.locator("[data-counter-value]");
    await expect(counters.first()).toBeVisible();
    for (const counter of await counters.all()) {
      expect((await counter.textContent())?.trim()).toBe(await counter.getAttribute("data-counter-value"));
    }
  });

  test("framer entrances do not move content", async ({ page }) => {
    await demoLogin(page, "candidate");
    await page.goto("/onboarding");
    await page.getByRole("button", { name: /Enter Details Manually/ }).click();
    await page.waitForTimeout(300);
    const moved = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("main [style*='transform']"))
        .map((el) => el.style.transform)
        .filter((t) => t && t !== "none" && !t.startsWith("scaleX"))
    );
    expect(moved).toEqual([]);
  });
});

test("server html of results is readable without javascript", async ({ browser }) => {
  // The mark ticks must render their real score in the server HTML, before hydration.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/dev/kit");
  await expect(page.getByRole("img", { name: "79 out of 100" })).toBeVisible();
  await context.close();
});

test("dark mode tells the browser to use dark controls", async ({ page }) => {
  await setTheme(page, "dark");
  await page.goto("/");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toContain("dark");
});

test.describe("student shell", () => {
  test.beforeEach(async ({ page }) => {
    await setTheme(page, "light");
    await demoLogin(page, "candidate");
  });

  test("one main landmark, skip link and current page", async ({ page }) => {
    for (const path of ["/dashboard/student", "/dashboard/student/visibility", "/dashboard/student/requests", "/dashboard/student/interview/prep"]) {
      await page.goto(path);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await page.locator("main").count(), path).toBe(1);
    }
    await page.goto("/dashboard/student");
    await page.keyboard.press("Tab");
    // In development the Next.js dev-tools portal takes the first tab stop; it does not exist in production.
    if (await page.evaluate(() => document.activeElement?.tagName === "NEXTJS-PORTAL")) await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await expect(page.locator('aside a[aria-current="page"]')).toHaveText(/Dashboard/);
  });

  test("header search is a labelled searchbox", async ({ page }) => {
    await expect(page.getByRole("searchbox", { name: "Search activity and requests" })).toBeVisible();
  });

  test("mobile drawer is a dialog with sign out", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const trigger = page.getByRole("button", { name: "Open navigation" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Navigation" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Sign Out" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("notification bell exposes its state", async ({ page }) => {
    const bell = page.getByRole("button", { name: /notifications/i });
    await expect(bell).toHaveAttribute("aria-expanded", "false");
    await bell.click();
    await expect(bell).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(bell).toHaveAttribute("aria-expanded", "false");
  });

  test("checklist states are announced", async ({ page }) => {
    await expect(page.locator("text=Not done").first()).toBeAttached();
  });

  test("interview answer controls have names", async ({ page }) => {
    await page.goto("/dashboard/student/interview");
    await passCameraConsent(page);
    // The current question decides the control: a code note, a written answer, or one-of-many options.
    const named = page
      .getByRole("textbox", { name: "Approach note" })
      .or(page.getByRole("textbox", { name: "Your Answer" }))
      .or(page.getByRole("radiogroup", { name: "Choose one answer" }));
    await expect(named.first()).toBeVisible({ timeout: 60_000 });
    const group = page.getByRole("radiogroup", { name: "Choose one answer" });
    if (await group.count()) {
      expect(await group.getByRole("radio").count()).toBeGreaterThan(1);
      expect(await group.locator('[role="radio"][tabindex="0"]').count()).toBe(1);
    }
  });

  test("onboarding chips expose pressed state", async ({ page }) => {
    await page.goto("/onboarding");
    await page.getByRole("button", { name: /Enter Details Manually/ }).click();
    await page.getByRole("button", { name: "Skills", exact: true }).click();
    await expect(page.getByLabel("Add custom skill")).toBeVisible();
    expect(await page.locator("main button[aria-pressed]").count()).toBeGreaterThan(3);
  });
});

test("login fields have names for password managers", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('input#email[name="email"][spellcheck="false"]')).toBeVisible();
  await expect(page.locator('input#password[name="password"]')).toBeVisible();
});

test("recruiter search controls are labelled", async ({ page }) => {
  await demoLogin(page, "recruiter");
  await page.goto("/dashboard/company/search");
  await expect(page.getByRole("searchbox", { name: "Describe the candidate" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Sort results" })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Minimum score" }).or(page.getByRole("textbox", { name: "Minimum score" }))).toBeVisible();
});
