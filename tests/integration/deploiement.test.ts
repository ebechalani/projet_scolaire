// Préparation de la mise en ligne : tâche planifiée et contrôle du compte de
// l'application — sur une vraie base PostgreSQL, sans aucun appel externe.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { GET, POST } from "@/app/api/cron/route";
import { closePool } from "@/server/db";
import { migrate } from "../../scripts/migrate";

const OWNER_URL = process.env.DATABASE_MIGRATION_URL as string;
const RUNTIME_URL = process.env.DATABASE_URL as string;
const WIDE_ROLE = "ps_test_compte_trop_large";

function withUser(url: string, user: string): string {
  const parsed = new URL(url);
  parsed.username = user;
  parsed.password = "sans-objet";
  return parsed.toString();
}

afterAll(async () => {
  await closePool();
});

describe("tâche planifiée /api/cron", () => {
  const SECRET = "jeton-de-test-0123456789";
  const previous = process.env.CRON_SECRET;
  const call = (handler: typeof GET, method: string, authorization?: string) =>
    handler(new Request("http://localhost/api/cron", { method, headers: authorization ? { authorization } : {} }));

  afterAll(() => {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  });

  it("reste fermée tant qu'aucun jeton n'est configuré", async () => {
    delete process.env.CRON_SECRET;
    expect((await call(GET, "GET", "Bearer ")).status).toBe(404);
    expect((await call(POST, "POST", `Bearer ${SECRET}`)).status).toBe(404);
  });

  it("refuse un jeton trop court, absent, faux ou passé dans l'adresse", async () => {
    process.env.CRON_SECRET = "court";
    expect((await call(GET, "GET", "Bearer court")).status).toBe(404);
    process.env.CRON_SECRET = SECRET;
    expect((await call(GET, "GET")).status).toBe(404);
    expect((await call(GET, "GET", `Bearer ${SECRET}x`)).status).toBe(404);
    expect((await call(POST, "POST", SECRET)).status).toBe(404);
    const inUrl = await GET(new Request(`http://localhost/api/cron?secret=${SECRET}`));
    expect(inUrl.status).toBe(404);
  });

  it("s'exécute en GET (planificateur de Vercel) comme en POST, sans donnée métier dans la réponse", async () => {
    process.env.CRON_SECRET = SECRET;
    for (const [handler, method] of [[GET, "GET"], [POST, "POST"]] as const) {
      const response = await call(handler, method, `Bearer ${SECRET}`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(["echecs", "envoyes", "etablissements"]);
      for (const value of Object.values(body)) expect(typeof value).toBe("number");
    }
  });
});

describe("contrôle du compte de l'application à la migration", () => {
  let owner: Client;

  beforeAll(async () => {
    owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    await owner.query(`drop role if exists ${WIDE_ROLE}`);
  });

  afterAll(async () => {
    await owner.query(`drop role if exists ${WIDE_ROLE}`);
    await owner.end();
  });

  it("accepte le compte prévu : distinct du propriétaire et sans privilège", async () => {
    const result = await migrate({ url: OWNER_URL, runtimeUrl: RUNTIME_URL, quiet: true, strict: true });
    expect(result.problems).toEqual([]);
    expect(result.applied).toEqual([]);
  });

  it("signale l'usage du compte propriétaire par l'application, et le bloque en mode strict", async () => {
    const result = await migrate({ url: OWNER_URL, runtimeUrl: OWNER_URL, quiet: true });
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain("compte propriétaire");
    await expect(migrate({ url: OWNER_URL, runtimeUrl: OWNER_URL, quiet: true, strict: true })).rejects.toThrow(
      /Compte applicatif non conforme/,
    );
  });

  it("bloque un compte absent de la base", async () => {
    await expect(
      migrate({ url: OWNER_URL, runtimeUrl: withUser(RUNTIME_URL, "ps_test_compte_absent"), quiet: true, strict: true }),
    ).rejects.toThrow(/n'existe pas encore/);
  });

  it("bloque un compte trop puissant et ne lui accorde pas le rôle applicatif", async () => {
    await owner.query(`create role ${WIDE_ROLE} login createrole`);
    await expect(
      migrate({ url: OWNER_URL, runtimeUrl: withUser(RUNTIME_URL, WIDE_ROLE), quiet: true, strict: true }),
    ).rejects.toThrow(/CREATEROLE/);
    const membership = await owner.query(
      `select 1 from pg_auth_members m join pg_roles r on r.oid = m.member join pg_roles g on g.oid = m.roleid
        where r.rolname = $1 and g.rolname = 'ps_app'`,
      [WIDE_ROLE],
    );
    expect(membership.rowCount).toBe(0);
  });

  it("n'inscrit jamais de mot de passe dans le message d'erreur", async () => {
    const error = await migrate({ url: OWNER_URL, runtimeUrl: OWNER_URL, quiet: true, strict: true }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(new URL(OWNER_URL).password);
  });
});
