import { defineConfig, devices } from "@playwright/test";
import { UI_BASE } from "./e2e/ui/helpers";

/**
 * UI checks that need no backend. Run the frontend with demo fallback first:
 *   NEXT_PUBLIC_DEMO_FALLBACK=true npm run dev -- --port 3101
 * (the "hirdup-frontend-offline-demo" launch config does this), then:
 *   npx playwright test -c playwright.ui.config.ts
 * Tests that need recruiter data skip themselves unless the API answers on E2E_API_URL.
 */
export default defineConfig({
  testDir: "./e2e/ui",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: UI_BASE,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
});
