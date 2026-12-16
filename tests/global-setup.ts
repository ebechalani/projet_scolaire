import { resetDatabase } from "../scripts/reset";

// Chaque exécution des tests repart d'une base de test vide et migrée.
export default async function setup() {
  const url =
    process.env.TEST_DATABASE_MIGRATION_URL ??
    "postgresql://ps_owner:ps_owner_dev@localhost:5432/projets_scolaires_test";
  const runtimeUrl =
    process.env.TEST_DATABASE_URL ?? "postgresql://ps_runtime:ps_runtime_dev@localhost:5432/projets_scolaires_test";
  if (!/_test(\?|$)/.test(new URL(url).pathname)) {
    throw new Error("Les tests exigent une base dont le nom se termine par « _test ».");
  }
  await resetDatabase({ url, runtimeUrl, quiet: true });
}
