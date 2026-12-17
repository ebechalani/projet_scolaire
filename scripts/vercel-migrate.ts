import "./env";
import { migrate } from "./migrate";

/**
 * Étape de construction sur Vercel : met la base à jour avant de compiler.
 *
 * Seule la mise en production touche la base. Un aperçu (branche ou demande de
 * fusion) ne l'atteint jamais : du code non relu ne doit pas modifier les
 * données réelles.
 */
async function main() {
  const target = process.env.VERCEL_ENV ?? "";
  if (target !== "production") {
    console.log(`Migrations ignorées : ce déploiement n'est pas une mise en production (${target || "hors Vercel"}).`);
    return;
  }
  const missing = ["DATABASE_URL", "DATABASE_MIGRATION_URL"].filter((name) => !(process.env[name] ?? "").trim());
  if (missing.length > 0) {
    throw new Error(
      `Variable(s) absente(s) pour la mise en production : ${missing.join(", ")}. ` +
        "Renseignez-les dans Vercel (Settings → Environment Variables, environnement Production) puis relancez le déploiement.",
    );
  }
  // Les migrations exigent l'adresse directe : le regroupeur de connexions de
  // l'hébergeur ne garantit pas qu'une même connexion serve toute l'opération.
  let host = "";
  try {
    host = new URL(process.env.DATABASE_MIGRATION_URL as string).hostname;
  } catch {
    throw new Error("DATABASE_MIGRATION_URL n'est pas une URL de connexion valide.");
  }
  if (host.split(".")[0].endsWith("-pooler")) {
    throw new Error(
      "DATABASE_MIGRATION_URL doit être l'adresse DIRECTE de la base (sans « -pooler » dans le nom du serveur). " +
        "L'adresse avec « -pooler » est réservée à DATABASE_URL.",
    );
  }
  await migrate({ strict: true });
}

main().catch((error) => {
  // Le message ne contient ni URL de connexion ni mot de passe.
  console.error(error instanceof Error ? error.message : "Échec de la mise à jour de la base.");
  process.exit(1);
});
