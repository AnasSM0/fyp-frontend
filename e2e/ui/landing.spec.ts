import { expect, test } from "@playwright/test";
import { expectCleanScreen, setTheme } from "./helpers";

const normalise = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();

test("hero", async ({ page }) => {
  await page.goto("/");
  expect(normalise(await page.locator("h1").textContent())).toBe("Stop applying. Get discovered.");
  await expect(page.getByRole("link", { name: "Start as Student" }).first()).toHaveAttribute("href", "/signup?role=candidate");
  await expect(page.getByRole("link", { name: "Hiring? Start as a recruiter" }).first()).toHaveAttribute(
    "href",
    "/signup?role=recruiter"
  );
});

test("sections exist in order", async ({ page }) => {
  await page.goto("/");
  const tops = await page.evaluate(() =>
    ["how-it-works", "features", "rankings"].map((id) => {
      const el = document.getElementById(id);
      return el ? el.getBoundingClientRect().top + window.scrollY : null;
    })
  );
  expect(tops.every((top) => top !== null)).toBe(true);
  expect(tops[0]!).toBeLessThan(tops[1]!);
  expect(tops[1]!).toBeLessThan(tops[2]!);
  await expect(page.getByText("Sample", { exact: true }).first()).toBeVisible();
  await page.locator("#rankings").scrollIntoViewIfNeeded();
  await expect(page.getByText(/Example data/).first()).toBeVisible();
});

test("demo links", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "candidate demo" })).toHaveAttribute("href", "/dashboard/student");
  await expect(page.getByRole("link", { name: "recruiter demo" })).toHaveAttribute("href", "/dashboard/company");
});

test("server html is readable without javascript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const h1 = page.locator("h1");
  await expect(h1).toBeVisible();
  // The hero entrance is a CSS animation (under 700ms) that runs without JS; check its end state.
  await page.waitForTimeout(800);
  const hidden = await h1.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) < 1) return node.tagName;
    }
    return null;
  });
  expect(hidden).toBeNull();
  await expect(page.getByText("Assessment report").first()).toBeVisible();
  await context.close();
});

test("reduced motion shows everything", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y <= height; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(30);
  }
  const reveals = await page.locator("[data-reveal]").evaluateAll((els) =>
    els.map((el) => ({ opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform }))
  );
  expect(reveals.length).toBeGreaterThan(0);
  for (const reveal of reveals) {
    expect(reveal.opacity).toBe("1");
    expect(reveal.transform).toBe("none");
  }
});

test("clean at both widths", async ({ page }) => {
  await page.goto("/");
  await expectCleanScreen(page, { width: 1440 });
  await expectCleanScreen(page, { width: 375 });
});

test("dark mode", async ({ page }) => {
  await setTheme(page, "dark");
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(0, 0, 0)");
  expect(await page.locator("h1").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(245, 245, 247)");
});
