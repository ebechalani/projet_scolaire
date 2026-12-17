import "./env";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { pgConnection, readSslSetting } from "../src/server/db-connection";

/**
 * Le compte de l'application ne doit rien pouvoir faire d'autre qu'endosser le
 * rôle restreint « ps_app ». Renvoie, en clair, ce qui s'en écarte.
 */
export async function runtimeAccountProblems(client: Client, runtimeUser: string): Promise<string[]> {
  const current = (await client.query<{ u: string }>("select current_user as u")).rows[0].u;
  if (runtimeUser === current) {
    return [
      `l'application se connecterait avec le compte propriétaire « ${runtimeUser} » : DATABASE_URL doit désigner un compte distinct de DATABASE_MIGRATION_URL`,
    ];
  }
  const row = (
    await client.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean; autres: string[] }>(
      `select r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
              coalesce((select array_agg(g.rolname::text order by g.rolname)
                          from pg_auth_members m join pg_roles g on g.oid = m.roleid
                         where m.member = r.oid and g.rolname <> 'ps_app'), '{}') as autres
         from pg_roles r where r.rolname = $1`,
      [runtimeUser],
    )
  ).rows[0];
  if (!row) return [`le compte « ${runtimeUser} » n'existe pas encore dans la base`];
  const problems: string[] = [];
  if (row.rolsuper) problems.push(`le compte « ${runtimeUser} » est super-utilisateur`);
  if (row.rolbypassrls) problems.push(`le compte « ${runtimeUser} » contourne les politiques d'isolation (BYPASSRLS)`);
  if (row.rolcreaterole) problems.push(`le compte « ${runtimeUser} » peut créer des rôles (CREATEROLE)`);
  if (row.rolcreatedb) problems.push(`le compte « ${runtimeUser} » peut créer des bases (CREATEDB)`);
  if (row.autres.length > 0) {
    problems.push(`le compte « ${runtimeUser} » appartient aussi à : ${row.autres.join(", ")}`);
  }
  return problems;
}

/**
 * Applique dans l'ordre les fichiers db/migrations/*.sql non encore appliqués.
 * Chaque migration s'exécute dans sa propre transaction.
 *
 * Avec `strict`, un compte applicatif absent ou trop puissant fait échouer
 * l'opération (mise en production) ; sinon il est seulement signalé.
 */
export async function migrate(
  options: { url?: string; runtimeUrl?: string; quiet?: boolean; strict?: boolean } = {},
): Promise<{ applied: string[]; problems: string[] }> {
  const url = options.url ?? process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_MIGRATION_URL (ou DATABASE_URL) n'est pas défini.");
  const runtimeUrl = options.runtimeUrl ?? process.env.DATABASE_URL;
  const log = options.quiet ? () => {} : console.log;

  const client = new Client(pgConnection(url, readSslSetting(process.env.DATABASE_SSL)));
  const appliedNow: string[] = [];
  const problems: string[] = [];
  await client.connect();
  try {
    // Deux mises à jour simultanées s'attendent au lieu de se chevaucher.
    // Le verrou est lié à la connexion : il se libère à sa fermeture.
    await client.query("select pg_advisory_lock(hashtext('projets_scolaires.migrations'))");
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
        appliedNow.push(file);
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
      if (runtimeUser) {
        problems.push(...(await runtimeAccountProblems(client, runtimeUser)));
        // Le rôle applicatif n'est accordé qu'à un compte conforme.
        if (problems.length === 0) {
          await client.query(`grant ps_app to ${client.escapeIdentifier(runtimeUser)}`);
          log(`✓ le compte « ${runtimeUser} » peut endosser le rôle ps_app`);
        }
      }
    }
    for (const problem of problems) log(`⚠ ${problem}`);
    if (options.strict && problems.length > 0) {
      throw new Error(`Compte applicatif non conforme : ${problems.join(" ; ")}.`);
    }
    log("Base à jour.");
  } finally {
    await client.end();
  }
  return { applied: appliedNow, problems };
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith("migrate")) {
  migrate().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
