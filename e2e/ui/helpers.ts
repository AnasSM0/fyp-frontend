import { APIRequestContext, expect, Page } from "@playwright/test";

export const UI_BASE = process.env.UI_BASE_URL ?? "http://localhost:3101";
export const API_BASE = process.env.E2E_API_URL ?? "http://localhost:8000";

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

/** WCAG contrast ratio between two computed `rgb()` / `rgba()` colour strings. */
export function contrast(fg: string, bg: string): number {
  const channels = (value: string) => {
    const m = value.match(/rgba?\(([^)]+)\)/);
    if (!m) throw new Error(`Not an rgb colour: ${value}`);
    return m[1].split(/[ ,/]+/).filter(Boolean).slice(0, 3).map(Number);
  };
  const luminance = (value: string) => {
    const [r, g, b] = channels(value).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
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
        if (getComputedStyle(el).color === "rgb(111, 96, 224)") weakViolet.push(describe(el));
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

/**
 * The interview opens a "Camera check" dialog in backend mode. Waits for the page to
 * leave its loading state (a cold dev compile plus the session load can take a while),
 * then, if the dialog appears within 5 s, picks the given choice.
 */
export async function passCameraConsent(page: Page, choice: "without" | "camera" = "without"): Promise<void> {
  const root = page.locator("[data-interview-mode]");
  await expect(root).toBeAttached({ timeout: 90_000 });
  await expect(root).not.toHaveAttribute("data-interview-mode", "loading", { timeout: 90_000 });
  const dialog = page.getByRole("dialog", { name: "Camera check" });
  try {
    await dialog.waitFor({ state: "visible", timeout: 5_000 });
  } catch {
    return;
  }
  await dialog.getByRole("button", { name: choice === "camera" ? "Turn on camera" : "Continue without camera" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

/**
 * Signs up a new candidate with a complete profile and puts its session in the
 * browser (the page must already be on the app's origin). A fresh account each
 * time: the plan never repeats a question for a candidate.
 */
export async function signInFreshCandidate(page: Page, request: APIRequestContext, prefix = "e2e"): Promise<string> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const signup = await request.post(`${API_BASE}/auth/signup`, {
    data: { email: `${prefix}-${id}@example.com`, password: `e2e-${id}-pass`, role: "candidate" },
  });
  expect(signup.ok(), `signup -> ${signup.status()}`).toBeTruthy();
  const { access_token: token, user } = (await signup.json()) as { access_token: string; user: unknown };
  const profile = await request.put(`${API_BASE}/profiles/candidate/me`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      full_name: "Interview E2E",
      university: "FAST NUCES",
      degree: "BS Computer Science",
      graduation_year: 2026,
      gpa: 3.5,
      gpa_scale: 4,
      target_role: "Full Stack Developer",
      experience_level: "Student / Early Career",
      tech_stack: ["React", "TypeScript", "FastAPI"],
      skills: ["Python", "TypeScript"],
      profile_complete: true,
    },
  });
  expect(profile.ok(), `profile -> ${profile.status()} ${await profile.text()}`).toBeTruthy();
  await page.evaluate(
    ([t, u]) => {
      window.localStorage.setItem("xlr8_api_token", t);
      window.localStorage.setItem("xlr8_api_user", u);
    },
    [token, JSON.stringify(user)]
  );
  return token;
}

/** An authenticated JSON call to the HirdUp API that fails the test on a non-2xx answer. */
export async function apiCall<T>(
  request: APIRequestContext,
  token: string,
  method: "GET" | "POST",
  path: string,
  data?: unknown
): Promise<T> {
  const response = await request.fetch(`${API_BASE}${path}`, {
    method,
    data,
    headers: { Authorization: `Bearer ${token}` },
    timeout: 90_000,
  });
  expect(response.ok(), `${method} ${path} -> ${response.status()} ${await response.text()}`).toBeTruthy();
  return (await response.json()) as T;
}
