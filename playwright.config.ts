import { defineConfig } from "@playwright/test";
const baseURL = process.env["BASE_URL"] ?? "http://127.0.0.1:5173";
export default defineConfig({
  testDir: "./e2e",
  timeout: 90000,
  workers: 1,
  expect: { timeout: 15000 },
  use: {
    baseURL,
    channel: process.env["CHROME_CHANNEL"] || undefined,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: {
    url: baseURL,
    command: "bun run dev --host 127.0.0.1 --port 5173",
    reuseExistingServer: true,
    timeout: 120000,
  },
});
