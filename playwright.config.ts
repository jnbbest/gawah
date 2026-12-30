import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  workers: 1,
  reporter: "list",
  outputDir: ".e2e",
  use: {
    baseURL: "http://localhost:3123",
    viewport: { width: 390, height: 844 },
    // Set GAWAH_BROWSER to "msedge" or "chrome" to use a browser you already have.
    channel: process.env.GAWAH_BROWSER,
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  webServer: { command: "node e2e/server.mjs", url: "http://localhost:3123/sign-in", timeout: 60_000 },
});
