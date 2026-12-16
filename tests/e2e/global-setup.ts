import { execFileSync } from "node:child_process";
import { E2E_ENV } from "../../playwright.config";

/** Repart d'une base de bout en bout vide, migrée et garnie du jeu fictif. */
export default function setup() {
  if (!/_e2e(\?|$)/.test(new URL(E2E_ENV.DATABASE_MIGRATION_URL).pathname)) {
    throw new Error("Les tests de bout en bout exigent une base dont le nom se termine par « _e2e ».");
  }
  const env = { ...process.env, ...E2E_ENV, NODE_ENV: "development" as const };
  execFileSync("npx", ["tsx", "scripts/reset.ts"], { env, stdio: "inherit" });
  execFileSync("npx", ["tsx", "scripts/seed.ts"], { env, stdio: "inherit" });
}
