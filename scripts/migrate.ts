import "./env";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

/**
 * Applique dans l'ordre les fichiers db/migrations/*.sql non encore appliqués.
 * Chaque migration s'exécute dans sa propre transaction.
 */
export async function migrate(options: { url?: string; runtimeUrl?: string; quiet?: boolean } = {}) {
  const url = options.url ?? process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_MIGRATION_URL (ou DATABASE_URL) n'est pas défini.");
  const runtimeUrl = options.runtimeUrl ?? process.env.DATABASE_URL;
  const log = options.quiet ? () => {} : console.log;

  const client = new Client({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: true } : undefined,
  });
  await client.connect();
  try {
    await client.query(
      `create table if not exists schema_migrations (
         name text primary key,
         applied_at timestamptz not null default now()
       )`,
    );
    const applied = new Set(
      (await client.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const dir = path.join(process.cwd(), "db", "migrations");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(path.join(dir, file), "utf8");
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        log(`✓ migration appliquée : ${file}`);
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Échec de la migration ${file} : ${(error as Error).message}`);
      }
    }

    // Si l'application se connecte avec un compte distinct, il doit pouvoir
    // endosser le rôle restreint « ps_app » (et seulement celui-ci).
    if (runtimeUrl) {
      const runtimeUser = decodeURIComponent(new URL(runtimeUrl).username).split(".")[0];
      const current = (await client.query<{ u: string }>("select current_user as u")).rows[0].u;
      if (runtimeUser && runtimeUser !== current) {
        const exists = await client.query("select 1 from pg_roles where rolname = $1", [runtimeUser]);
        if (exists.rowCount) {
          await client.query(`grant ps_app to ${client.escapeIdentifier(runtimeUser)}`);
          log(`✓ le compte « ${runtimeUser} » peut endosser le rôle ps_app`);
        } else {
          log(`⚠ le compte « ${runtimeUser} » n'existe pas encore dans la base.`);
        }
      }
    }
    log("Base à jour.");
  } finally {
    await client.end();
  }
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith("migrate")) {
  migrate().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
