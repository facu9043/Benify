import path from "node:path";
import { pathToFileURL } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * E2E de pantallas (Frontend). Separado del de QA (playwright.config.ts): otro puerto (rango 3110-3119)
 * y la base de desarrollo del worktree (5433; la 5435 es del Director). Con FE_BASE_URL se usa un servidor ya levantado.
 */
const PORT = 3111;
const HOST = "127.0.0.1";
const BASE_URL = process.env.FE_BASE_URL ?? `http://${HOST}:${PORT}`;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://beni_app:beni_app_dev_only@localhost:5433/beni";
process.env.E2E_DATABASE_URL = DATABASE_URL;
const HIBP_STUB = pathToFileURL(path.join(process.cwd(), "tests", "e2e", "support", "hibp-stub.mjs")).href;

export default defineConfig({
  testDir: "tests/e2e/frontend",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "test-results/frontend",
  use: { baseURL: BASE_URL, trace: "off", locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires" },
  projects: [
    { name: "escritorio-1280", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    {
      name: "movil-375",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: process.env.FE_BASE_URL
    ? undefined
    : {
        command: `npm run build && npm start -- --port ${PORT} --hostname ${HOST}`,
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 300_000,
        env: {
          DATABASE_URL,
          BETTER_AUTH_URL: BASE_URL,
          BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "fe-e2e-secret-solo-para-pruebas-locales-0123456789",
          TRUSTED_IP_HEADER: "x-real-ip",
          CRON_SECRET: "fe-cron-secret-solo-para-pruebas-locales",
          EMAIL_DRIVER: "outbox",
          STORAGE_DRIVER: "local",
          SUPPORT_EMAIL: "soporte-fe@example.com",
          NODE_OPTIONS: `--import ${HIBP_STUB}`,
        },
      },
});
