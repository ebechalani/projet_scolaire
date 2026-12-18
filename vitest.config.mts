import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DB = "projets_scolaires_test";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? `postgresql://ps_runtime:ps_runtime_dev@localhost:5432/${TEST_DB}`,
      DATABASE_MIGRATION_URL:
        process.env.TEST_DATABASE_MIGRATION_URL ?? `postgresql://ps_owner:ps_owner_dev@localhost:5432/${TEST_DB}`,
      PLATFORM_ADMINS: "00000000-0000-4000-8000-00000000aaaa:00000000-0000-4000-8000-000000000001",
      // Aucun appel externe pendant les tests.
      AI_PROVIDER: "aucun",
      ANTHROPIC_API_KEY: "",
      GEMINI_API_KEY: "",
    },
  },
});
