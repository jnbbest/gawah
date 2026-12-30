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
  webServer: [
    { command: "node e2e/server.mjs", url: "http://localhost:3123/sign-in", timeout: 60_000 },
    // The same app with no database at all, to prove that the demo and the website need none.
    { command: "node node_modules/next/dist/bin/next start -p 3124", url: "http://localhost:3124/demo", timeout: 60_000, env: { DATABASE_URL: "", SETUP_CODE: "" } },
  ],
});
