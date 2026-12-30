import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests-e2e",
  timeout: 90_000,
  workers: 1,
  reporter: "./playwright-safe-reporter.ts",
  preserveOutput: "never",
  webServer: process.env.TELEXPENSE_E2E === "1" ? {
    command: "npm run start -- --hostname 127.0.0.1 --port 3107",
    url: "http://127.0.0.1:3107/api/health",
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "ignore",
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 }
  } : undefined,
  use: {
    baseURL: "http://127.0.0.1:3107",
    timezoneId: "UTC",
    trace: "off",
    screenshot: "off",
    video: "off"
  }
});
