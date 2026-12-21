import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running stack:
 *   backend:  uvicorn app.main:app --port 8000   (stub AI is fine; see backend/.env)
 *   frontend: npm run dev -- --port 3100
 * Override with E2E_BASE_URL / E2E_API_URL. Against live AI (hosted stack) also set
 * E2E_LLM_ANSWERS=1 and DEEPSEEK_API_KEY so test candidates answer well enough to publish.
 */
export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["ui/**"],
  timeout: process.env.E2E_LLM_ANSWERS === "1" ? 420_000 : 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
});
