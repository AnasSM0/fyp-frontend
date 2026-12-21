import { expect, test } from "@playwright/test";
import { setTheme } from "./helpers";

const bodyStyle = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.body);
    return { color: style.color, background: style.backgroundColor, family: style.fontFamily };
  });

test("mona sans is the interface font", async ({ page }) => {
  await page.goto("/");
  expect((await bodyStyle(page)).family).toContain("Mona Sans");
  const mono = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.className = "font-mono";
    probe.textContent = "82";
    document.body.appendChild(probe);
    return getComputedStyle(probe).fontFamily;
  });
  expect(mono).toContain("IBM Plex Mono");
});

test("dark is the default", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/dark/);
  const style = await bodyStyle(page);
  expect(style.background).toBe("rgb(16, 16, 19)");
  expect(style.color).toBe("rgb(237, 237, 240)");
});

test("light palette", async ({ page }) => {
  await setTheme(page, "light");
  await page.goto("/");
  const style = await bodyStyle(page);
  expect(style.background).toBe("rgb(253, 253, 253)");
  expect(style.color).toBe("rgb(27, 27, 32)");
});

test("dark accent ink", async ({ page }) => {
  await page.goto("/");
  const ink = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-accent-ink").trim()
  );
  expect(ink.toUpperCase()).toBe("#9789F2");
});

test("weights stop at 600", async ({ page }) => {
  await page.goto("/");
  const weight = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.className = "font-bold";
    probe.textContent = "Bold";
    document.body.appendChild(probe);
    return getComputedStyle(probe).fontWeight;
  });
  expect(weight).toBe("600");
});
