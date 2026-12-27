import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:9998";

// The editor in a real browser, with its real Worker and a GitHub that lives in
// memory (tests/harness.ts).
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "line" : "html",
  use: {
    baseURL: url,
    timezoneId: "America/Los_Angeles",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "bun run build && bunx vite preview --port 9998 --strictPort",
    url,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
