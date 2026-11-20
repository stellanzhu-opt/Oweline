import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * E2E runs against a local mock-mode server (STRIPE_MODE unset).
 * The demo account is only available outside production, which is exactly the
 * environment these tests target.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    colorScheme: "dark",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts/,
    },
    {
      name: "chromium-dark-os",
      use: { ...devices["Desktop Chrome"], colorScheme: "dark" },
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts/,
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `pnpm dev --port ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 180_000,
        env: {
          DATABASE_URL: "",
          PGLITE_DATA_DIR: mkdtempSync(path.join(tmpdir(), "oweline-e2e-")),
          STRIPE_MODE: "mock",
          NEXT_PUBLIC_APP_URL: BASE_URL,
          // CI has no .env.local, so Auth.js and the crypto helpers need fixed
          // test-only values. These are literals in the repository and are
          // never used outside the mock-mode Playwright server.
          AUTH_SECRET: "e2e-only-auth-secret-not-for-production",
          ENCRYPTION_KEY: "e2e-only-encryption-key-not-for-production",
          AUTH_TRUST_HOST: "true",
          // Never send real authentication mail from the automated suite,
          // even if the developer's .env.local contains live Resend keys.
          AUTH_MAIL_MODE: "mock",
          // Repeated demo logins would otherwise trip the production-shaped
          // limiter mid-suite. Ignored when NODE_ENV=production.
          E2E_DISABLE_RATE_LIMIT: "1",
          // Self-serve lifecycle changes default to "off" in production until
          // Creem contract verification completes. The mock-mode suite has no
          // real provider behind it, so enable the flags to keep the upgrade,
          // downgrade and cycle-change UI under test.
          BILLING_SELF_SERVE_UPGRADE: "on",
          BILLING_SELF_SERVE_DOWNGRADE: "on",
          BILLING_SELF_SERVE_CYCLE_CHANGE: "on",
        },
      },
});


