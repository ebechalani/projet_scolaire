import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { pgConnection } from "./db-connection";
import { databaseSsl, databaseUrl } from "./env";

// Les dates et heures « civiles » restent des chaînes (AAAA-MM-JJ, HH:MM:SS) :
// aucune conversion implicite de fuseau.
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1083, (v) => v);

/**
 * Contexte d'une transaction. Il alimente les politiques d'isolation de la base :
 * - schoolId : établissement actif (seules ses données métier sont visibles) ;
 * - platformAdmin : gestion des établissements, sans accès à leurs dossiers ;
 * - system : authentification uniquement (sessions, rattachement des invitations).
 */
export type DbContext = {
  userId?: string | null;
  schoolId?: string | null;
  platformAdmin?: boolean;
  system?: boolean;
};

export interface Db {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<T[]>;
  one<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<T>;
  maybeOne<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<T | null>;
  /** Change l'établissement actif de la transaction (création d'un établissement). */
  setSchool(schoolId: string): Promise<void>;
}

const globalForPool = globalThis as unknown as { __psPool?: Pool };

export function pool(): Pool {
  if (!globalForPool.__psPool) {
    const created = new Pool({
      ...pgConnection(databaseUrl(), databaseSsl()),
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idleTimeoutMillis: 10_000,
      // Une base hébergée peut être en veille : on attend son réveil, pas indéfiniment.
      connectionTimeoutMillis: 20_000,
    });
    // Une connexion au repos peut être fermée par l'hébergeur. Sans écouteur,
    // cet événement arrêterait le processus ; le pool écarte lui-même la connexion.
    created.on("error", (error) => {
      console.warn(`Connexion à la base fermée au repos (${(error as { code?: string }).code ?? "sans code"}).`);
    });
    globalForPool.__psPool = created;
  }
  return globalForPool.__psPool;
}

export async function closePool(): Promise<void> {
  if (globalForPool.__psPool) {
    await globalForPool.__psPool.end();
    globalForPool.__psPool = undefined;
  }
}

function wrap(client: PoolClient): Db {
  async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
    const res = await client.query<T>(text, params);
    return res.rows;
  }
  return {
    query,
    async one<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T> {
      const rows = await query<T>(text, params);
      if (rows.length !== 1) throw new Error(`Une ligne attendue, ${rows.length} obtenue(s).`);
      return rows[0];
    },
    async maybeOne<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
      const rows = await query<T>(text, params);
      return rows.length > 0 ? rows[0] : null;
    },
    async setSchool(schoolId: string) {
      await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
    },
  };
}

/**
 * Exécute `fn` dans une transaction qui s'exécute TOUJOURS sous le rôle restreint
 * « ps_app » avec le contexte fourni. C'est l'unique porte d'entrée vers la base.
 */
export async function withDb<T>(ctx: DbContext, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    await client.query("set local role ps_app");
    await client.query(
      `select set_config('app.user_id', $1, true),
              set_config('app.school_id', $2, true),
              set_config('app.platform_admin', $3, true),
              set_config('app.system', $4, true)`,
      [ctx.userId ?? "", ctx.schoolId ?? "", ctx.platformAdmin ? "on" : "off", ctx.system ? "on" : "off"],
    );
    const result = await fn(wrap(client));
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // la connexion est peut-être déjà fermée
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Paramètres nommés : remplace `:nom` par `$n`. Les conversions `::type` sont
 * laissées intactes.
 */
export function named(text: string, params: Record<string, unknown>): [string, unknown[]] {
  const values: unknown[] = [];
  const index = new Map<string, number>();
  const sql = text.replace(/(?<![:\w]):([a-zA-Z_][a-zA-Z0-9_]*)/g, (_match, name: string) => {
    if (!(name in params)) throw new Error(`Paramètre SQL manquant : ${name}`);
    let i = index.get(name);
    if (i === undefined) {
      values.push(params[name]);
      i = values.length;
      index.set(name, i);
    }
    return `$${i}`;
  });
  return [sql, values];
}
