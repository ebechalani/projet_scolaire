import "./env";
import { closePool } from "../src/server/db";
import { seedDemo } from "../src/server/demo/seed";
import { DEMO_PLATFORM_ADMIN } from "../src/server/demo/identities";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Le jeu de données fictives ne s'installe pas en production.");
  }
  // La super-administratrice fictive doit être désignée par configuration.
  if (!(process.env.PLATFORM_ADMINS ?? "").toLowerCase().includes(DEMO_PLATFORM_ADMIN)) {
    throw new Error(
      `Ajoutez d'abord dans .env.local :\nPLATFORM_ADMINS=${DEMO_PLATFORM_ADMIN}\n(identité fictive de la super-administratrice de démonstration)`,
    );
  }
  const result = await seedDemo();
  console.log(
    result === "installe"
      ? "✓ Jeu de démonstration installé : Lycée des Cèdres (école A), Collège Les Oliviers (école B), une demande en attente."
      : "Le jeu de démonstration est déjà présent : rien n'a été modifié.",
  );
}

main()
  .catch((error) => {
    console.error(process.env.DEBUG ? error : error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
