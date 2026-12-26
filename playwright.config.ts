import { defineConfig, devices } from "@playwright/test";

const PORT = 3130;
const HOST = "127.0.0.1";
const BASE_URL = `http://${HOST}:${PORT}`;
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://beni:beni_dev_only@localhost:5433/beni_qa";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: BASE_URL,
    trace: "off",
  },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "movil-pixel", use: { ...devices["Pixel 7"] } },
    {
      name: "movil-iphone",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: `npm run build && npm start -- --port ${PORT} --hostname ${HOST}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      DATABASE_URL,
      BETTER_AUTH_URL: BASE_URL,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "qa-e2e-secret-solo-para-pruebas-locales-0123456789",
    },
  },
});
