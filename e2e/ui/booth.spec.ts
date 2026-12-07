import { expect, Page, test } from "@playwright/test";
import { demoLogin } from "./helpers";

/**
 * Booth mode start screen and the full client reset. Backend calls are mocked, so this
 * needs only the frontend. Start it with NEXT_PUBLIC_BOOTH_MODE=true (the
 * "hirdup-frontend-booth-dev" launch config); the Sign Out case also works without it.
 */

const GUEST_USER = { id: "guest-1", email: "guest-1@booth.local", role: "candidate", is_active: true };

async function mockGuest(page: Page, bodies: Array<Record<string, unknown>> = []) {
  await page.route("**/booth/guest", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ access_token: "booth-token", token_type: "bearer", user: GUEST_USER }),
    });
  });
  await page.route("**/assessments/sessions/me/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "null" })
  );
}

async function keysMatching(page: Page, pattern: RegExp): Promise<string[]> {
  return page.evaluate(
    (source) => Object.keys(window.localStorage).filter((key) => new RegExp(source).test(key)),
    pattern.source
  );
}

test("start screen shows both paths", async ({ page }) => {
  await page.goto("/booth");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Get interviewed by AI. Then hire yourself.");
  await expect(page.getByRole("button", { name: /Quick tour, about 7 min/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Full experience, 25 to 35 min/ })).toBeVisible();
  for (const role of ["Frontend", "Backend", "Full Stack", "AI/ML", "Database"]) {
    await expect(page.getByRole("button", { name: role, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel("GPA", { exact: true })).toBeVisible();
  for (const scale of ["4", "5", "10"]) {
    await expect(page.getByRole("button", { name: scale, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel(/First name/)).toBeVisible();
  await expect(page.getByText(/camera/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /what we store/i })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("link", { name: "See the normal signup page" })).toHaveAttribute("href", "/signup");
  // Quick tour needs a role and a GPA first.
  await expect(page.getByRole("button", { name: /Quick tour/ })).toBeDisabled();
});

test("quick tour creates a guest and opens prep", async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, bodies);
  await page.goto("/booth");
  await page.getByRole("button", { name: "Frontend", exact: true }).click();
  await page.getByLabel("GPA", { exact: true }).fill("3.2");
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByRole("button", { name: /Quick tour/ }).click();
  await page.waitForURL(/\/dashboard\/student\/interview\/prep$/, { timeout: 60_000 });
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ role: "candidate", path: "quick", target_role: "frontend", gpa: 3.2, gpa_scale: 4 });
  expect(String(bodies[0].visit_id)).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  const visit = await page.evaluate(() => JSON.parse(window.localStorage.getItem("hirdup_booth_visit") ?? "null"));
  expect(visit.path).toBe("quick");
  expect(visit.candidate.token).toBe("booth-token");
  expect(await page.evaluate(() => window.localStorage.getItem("xlr8_api_token"))).toBe("booth-token");
});

test("full experience opens onboarding", async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await mockGuest(page, bodies);
  await page.goto("/booth");
  await page.getByLabel(/First name/).fill("Sara");
  await page.getByRole("button", { name: /Full experience/ }).click();
  await page.waitForURL(/\/onboarding$/, { timeout: 60_000 });
  expect(bodies[0]).toMatchObject({ role: "candidate", path: "full", first_name: "Sara" });
});

test("opening /booth clears a previous visitor", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => {
    window.localStorage.setItem("xlr8_api_token", "old-token");
    window.localStorage.setItem("hirdup_booth_visit", JSON.stringify({ visit_id: "old-visit-1", path: "quick" }));
    window.localStorage.setItem("hirdup:draft:s1:q1:python", "print('old')");
    window.sessionStorage.setItem("anything", "old");
  });
  await page.goto("/booth");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup)/)).toEqual([]);
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
});

test("sign out clears all client state", async ({ page }) => {
  await demoLogin(page, "candidate");
  await page.evaluate(() => {
    window.localStorage.setItem("xlr8_active_assessment_session_id", "s1");
    window.localStorage.setItem("xlr8_finished_assessment_session_id", "s0");
    window.localStorage.setItem("hirdup:draft:s1:q1:python", "print('draft')");
    window.localStorage.setItem("hirdup:draft-language:s1:q1", "python");
    window.localStorage.setItem("hirdup_booth_visit", JSON.stringify({ visit_id: "v-12345678", path: "quick" }));
    window.localStorage.setItem("dev_ai_provider", "stub");
  });
  await page.getByRole("button", { name: "Sign Out" }).first().click();
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  await expect.poll(() => keysMatching(page, /^(xlr8_|hirdup|dev_ai_provider)/)).toEqual([]);
});
