import { defineConfig } from "@playwright/test";

// Tests de bout en bout : serveur de développement local, base dédiée
// « projets_scolaires_e2e », identités fictives, aucun service externe.
const PORT = 3100;
const DB = "projets_scolaires_e2e";

export const E2E_ENV = {
  APP_URL: `http://localhost:${PORT}`,
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? `postgresql://ps_runtime:ps_runtime_dev@localhost:5432/${DB}`,
  DATABASE_MIGRATION_URL: process.env.E2E_DATABASE_MIGRATION_URL ?? `postgresql://ps_owner:ps_owner_dev@localhost:5432/${DB}`,
  PLATFORM_ADMINS: "00000000-0000-4000-8000-00000000aaaa:00000000-0000-4000-8000-000000000001",
  AUTH_DEV_LOGIN: "true",
  // Aucun envoi externe pendant les tests.
  AI_PROVIDER: "aucun",
  ANTHROPIC_API_KEY: "",
  GEMINI_API_KEY: "",
  MICROSOFT_CLIENT_ID: "",
  MICROSOFT_CLIENT_SECRET: "",
};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "fr-FR",
    timezoneId: "Asia/Beirut",
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: E2E_ENV,
  },
});
