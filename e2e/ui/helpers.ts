import { expect, Page } from "@playwright/test";

export const UI_BASE = process.env.UI_BASE_URL ?? "http://localhost:3101";
const API_BASE = process.env.E2E_API_URL ?? "http://localhost:8000";

/** Logs in through the login page's demo buttons (works offline when demo fallback is on). */
export async function demoLogin(page: Page, role: "candidate" | "recruiter") {
  await page.goto("/login");
  await page.getByRole("button", { name: role === "candidate" ? "Candidate demo" : "Recruiter demo" }).click();
  await page.waitForURL(role === "candidate" ? /\/dashboard\/student$/ : /\/dashboard\/company$/, { timeout: 60_000 });
}

/** Fails if the page fell back to local demo data, which hides real backend problems. */
export async function expectRealBackend(page: Page) {
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Backend unavailable/i)).toHaveCount(0);
}

/** Must run before the first navigation: next-themes reads localStorage.theme on load. */
export async function setTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => {
    window.localStorage.setItem("theme", value);
  }, theme);
}

type SlopReport = {
  overflow: number;
  innerOverflow: string[];
  weakViolet: string[];
  heavy: string[];
  shouting: string[];
  gradients: string[];
};

/** Asserts the screen has no sideways scroll and none of the visual tells the redesign removes. */
export async function expectCleanScreen(page: Page, opts: { width?: number } = {}) {
  if (opts.width) {
    const size = page.viewportSize();
    await page.setViewportSize({ width: opts.width, height: size?.height ?? 900 });
    await page.waitForTimeout(300);
  }
  const report = await page.evaluate<SlopReport>(() => {
    const describe = (el: Element) => {
      const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${text}"`;
    };
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const ownText = (el: Element) =>
      Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim());

    const heavy: string[] = [];
    const shouting: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (!visible(el) || !ownText(el)) continue;
      const style = getComputedStyle(el);
      if (Number(style.fontWeight) > 600) heavy.push(`${describe(el)} weight ${style.fontWeight}`);
      const fontSize = parseFloat(style.fontSize) || 16;
      const tracking = style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing) / fontSize;
      // Sentence case everywhere: flag any uppercased label, and any tracked-out text.
      if (style.textTransform === "uppercase" || tracking > 0.05) shouting.push(describe(el));
    }

    const gradients: string[] = [];
    const main = document.querySelector("main") ?? document.body;
    for (const el of Array.from(main.querySelectorAll("*"))) {
      if (!visible(el) || el.closest("[data-allow-gradient]")) continue;
      if (getComputedStyle(el).backgroundImage.includes("gradient(")) gradients.push(describe(el));
    }

    // Portal screens scroll inside their own panes, so check those too, not only the document.
    const innerOverflow: string[] = [];
    for (const pane of Array.from(document.querySelectorAll<HTMLElement>("main, #app-main"))) {
      if (visible(pane) && pane.scrollWidth > pane.clientWidth + 1) innerOverflow.push(`${describe(pane)} by ${pane.scrollWidth - pane.clientWidth}px`);
    }

    // In dark mode, violet text must use --color-accent-ink; the fill violet is too dim as text.
    const weakViolet: string[] = [];
    if (document.documentElement.classList.contains("dark")) {
      for (const el of Array.from(document.body.querySelectorAll("*"))) {
        if (!visible(el) || !ownText(el)) continue;
        if (getComputedStyle(el).color === "rgb(117, 89, 240)") weakViolet.push(describe(el));
      }
    }

    return {
      innerOverflow,
      weakViolet: weakViolet.slice(0, 10),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      heavy: heavy.slice(0, 10),
      shouting: shouting.slice(0, 10),
      gradients: gradients.slice(0, 10),
    };
  });

  expect(report.overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
  expect(report.innerOverflow, "a scroll pane scrolls sideways").toEqual([]);
  expect(report.weakViolet, "dim violet text in dark mode").toEqual([]);
  expect(report.heavy, "text heavier than 600").toEqual([]);
  expect(report.shouting, "uppercase tracked labels").toEqual([]);
  expect(report.gradients, "gradient backgrounds").toEqual([]);
}

/** True when the HirdUp API answers; tests that need real recruiter data skip otherwise. */
export async function backendAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(5000) });
    return response.ok;
  } catch {
    return false;
  }
}
