import "./env";
import path from "node:path";
import { Client } from "pg";
import { pgConnection, readSslSetting } from "../src/server/db-connection";
import { migrate } from "./migrate";

/**
 * Remet une base à zéro puis rejoue les migrations. Par sécurité, refuse toute
 * base qui n'est pas locale, sauf si CONFIRM_RESET=<nom de la base>.
 */
export async function resetDatabase(options: { url?: string; runtimeUrl?: string; quiet?: boolean } = {}) {
  const url = options.url ?? process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_MIGRATION_URL (ou DATABASE_URL) n'est pas défini.");
  const parsed = new URL(url);
  const database = parsed.pathname.replace(/^\//, "");
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (!local && process.env.CONFIRM_RESET !== database) {
    throw new Error(
      `Refus de réinitialiser la base distante « ${database} ». Pour confirmer : CONFIRM_RESET=${database}`,
    );
  }
  const client = new Client(pgConnection(url, readSslSetting(process.env.DATABASE_SSL)));
  await client.connect();
  try {
    await client.query("drop schema if exists public cascade");
    await client.query("drop schema if exists app cascade");
    await client.query("create schema public");
  } finally {
    await client.end();
  }
  await migrate({ url, runtimeUrl: options.runtimeUrl, quiet: options.quiet });
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith("reset")) {
  resetDatabase().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
