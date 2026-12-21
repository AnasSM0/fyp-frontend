import { expect, test } from "@playwright/test";
import { API_BASE, backendAvailable, expectCleanScreen } from "./helpers";

// Seeded by app.seed.demo_accounts (and scripts/demo/start-demo.ps1).
const ADMIN_EMAIL = "admin@xlr8hire.demo";
const ADMIN_PASSWORD = "demo1234";

test("admin signs in, disables and re-enables an account, sees the audit log", async ({ page, request }) => {
  test.skip(!(await backendAvailable()), "admin data needs the HirdUp API");

  const email = `admin-e2e-${Date.now()}@example.com`;
  const signup = await request.post(`${API_BASE}/auth/signup`, {
    data: { email, password: "password123", role: "candidate" },
  });
  expect(signup.status()).toBe(201);

  await page.goto("/login");
  await page.getByLabel("Email address").fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await page.waitForURL(/\/dashboard\/admin$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
  await expect(page.getByText("Candidates", { exact: true })).toBeVisible();
  await expectCleanScreen(page, { width: 1440 });

  await page.getByRole("link", { name: "Users" }).first().click();
  await page.getByPlaceholder("Search by email").fill(email);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const row = page.getByRole("row", { name: new RegExp(email) });
  await expect(row.getByText("Active")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept("e2e check"));
  await row.getByRole("button", { name: "Disable" }).click();
  await expect(row.getByText("Disabled")).toBeVisible();

  const login = await request.post(`${API_BASE}/auth/login`, { data: { email, password: "password123" } });
  expect(login.status()).toBe(403);

  await row.getByRole("button", { name: "Enable" }).click();
  await expect(row.getByText("Active")).toBeVisible();

  await page.getByRole("link", { name: "Activity log" }).first().click();
  await page.getByLabel("Administrator actions only").check();
  await expect(page.getByRole("row", { name: new RegExp(`admin.user_disabled.*${email}`) }).first()).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(`admin.user_enabled.*${email}`) }).first()).toBeVisible();
});

test("candidate is sent away from the admin portal", async ({ page }) => {
  test.skip(!(await backendAvailable()), "needs the HirdUp API");
  await page.goto("/login");
  await page.getByRole("button", { name: "Candidate demo" }).click();
  await page.waitForURL(/\/dashboard\/student$/, { timeout: 60_000 });
  await page.goto("/dashboard/admin");
  await page.waitForURL(/\/dashboard\/student$/, { timeout: 30_000 });
});
