// Import groupé de membres : liste collée et groupe Microsoft 365.
// Microsoft (connexion et annuaire) est SIMULÉ en local : voir tests/fake-microsoft.ts.

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asActor } from "@/server/actor";
import { resetDiscoveryCache, type PendingLogin } from "@/server/auth/microsoft";
import { signInAs } from "@/server/demo/builder";
import { withDb } from "@/server/db";
import { getGroup, listGroupMembers, listMyGroups, searchGroups } from "@/server/microsoft/graph";
import { runDailyJobs } from "@/server/services/emails";
import {
  confirmImport,
  createGroupMembersImport,
  createListImport,
  discardImport,
  getImport,
} from "@/server/services/member-imports";
import { listMembers } from "@/server/services/members";
import { createWorld, expectAppError, person } from "../helpers";
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FAKE_GRAPH_TOKEN, startFakeMicrosoft, user, type FakeMicrosoft } from "../fake-microsoft";

// Les routes lisent la session dans les cookies de la requête : ici, un simple bocal.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  }),
}));

import { GET as startDirectory } from "@/app/api/auth/microsoft/annuaire/route";
import { GET as callback } from "@/app/api/auth/microsoft/callback/route";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let fake: FakeMicrosoft;

const TEAM = "aaaaaaaa-0000-4000-8000-000000000001";
const HUGE = "aaaaaaaa-0000-4000-8000-000000000002";

beforeAll(async () => {
  world = await createWorld();
  fake = await startFakeMicrosoft();
  process.env.MICROSOFT_CLIENT_ID = FAKE_CLIENT_ID;
  process.env.MICROSOFT_CLIENT_SECRET = FAKE_CLIENT_SECRET;
  process.env.MICROSOFT_AUTHORITY = `${fake.base}/organizations/v2.0`;
  process.env.MICROSOFT_GRAPH_URL = `${fake.base}/graph/v1.0`;
  process.env.APP_URL = "http://localhost:3000";
  resetDiscoveryCache();
});

afterAll(async () => {
  await fake.close();
  for (const key of ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "MICROSOFT_AUTHORITY", "MICROSOFT_GRAPH_URL"]) delete process.env[key];
  resetDiscoveryCache();
});

beforeEach(() => {
  jar.clear();
  fake.graphCalls.length = 0;
  fake.graphStatus = null;
  fake.foreignNextLink = null;
  fake.pageSize = 200;
  fake.myGroups = [];
  fake.searchResults = [];
  fake.groups = new Map([[TEAM, { id: TEAM, displayName: "Équipe sciences", mail: "sciences@cedres.example" }]]);
  fake.members = new Map();
});

const address = (local: string) => `${local}.${randomUUID().slice(0, 6)}@cedres.example`;

describe("import à partir d'une liste collée", () => {
  it("propose les personnes sans rien autoriser, puis n'autorise que celles qui sont cochées", async () => {
    const admin = await person(world, "a-admin");
    const [one, two, three] = [address("alice.durand"), address("bruno.petit"), address("chloe.roux")];
    const existing = world.profiles["a-enseignant"].email;

    const before = await asActor(admin, (db) => listMembers(db, admin));
    const id = await asActor(admin, (db) => createListImport(db, admin, `Alice Durand <${one}>\n${two}\n${three}\n${existing}\nligne illisible`));
    const proposal = await asActor(admin, (db) => getImport(db, admin, id));
    expect(proposal.entries.map((e) => [e.email, e.alreadyMember])).toEqual([
      [one, false],
      [two, false],
      [three, false],
      [existing, true],
    ]);
    expect(proposal.skipped).toBe(1);
    // À ce stade, personne n'a été autorisé.
    expect(await asActor(admin, (db) => listMembers(db, admin))).toHaveLength(before.length);

    const result = await asActor(admin, (db) =>
      confirmImport(db, admin, id, { emails: [one, two, existing, "intrus@ailleurs.example"], roles: ["enseignant"] }),
    );
    expect(result).toEqual({ created: 2, alreadyMembers: 1 });

    const after = await asActor(admin, (db) => listMembers(db, admin));
    const emails = after.map((m) => m.email);
    expect(emails).toContain(one);
    expect(emails).toContain(two);
    // Non cochée : pas autorisée. Absente de la proposition : jamais autorisée.
    expect(emails).not.toContain(three);
    expect(emails).not.toContain("intrus@ailleurs.example");
    expect(after.find((m) => m.email === one)).toMatchObject({ displayName: "Alice Durand", roles: ["enseignant"], status: "invite" });
    // La personne déjà autorisée garde ses droits tels quels.
    expect(after.find((m) => m.email === existing)).toEqual(before.find((m) => m.email === existing));

    // La proposition est supprimée après l'import, et chaque autorisation est journalisée.
    await expectAppError(asActor(admin, (db) => getImport(db, admin, id)), "introuvable");
    const audit = await asActor(admin, (db) =>
      db.query<{ action: string; data: { email?: string; autorises?: number } }>(
        "select action, data from audit_log where school_id = $1 and action in ('membre.invite', 'membre.import') and created_at > now() - interval '1 minute'",
        [admin.schoolId],
      ),
    );
    expect(audit.filter((a) => a.action === "membre.invite").map((a) => a.data.email)).toEqual(expect.arrayContaining([one, two]));
    expect(audit.some((a) => a.action === "membre.import" && a.data.autorises === 2)).toBe(true);
  });

  it("une personne importée n'accède à l'école qu'avec l'adresse exacte, depuis l'organisation de l'école", async () => {
    const admin = await person(world, "a-admin");
    const imported = address("nouvelle.collegue");
    const id = await asActor(admin, (db) => createListImport(db, admin, imported));
    await asActor(admin, (db) => confirmImport(db, admin, id, { emails: [imported], roles: ["enseignant"] }));
    const tenant = world.profiles["a-admin"].msTenantId;

    // Même domaine, même organisation, mais adresse non importée : aucun accès.
    const neighbour = await signInAs({ msTenantId: tenant, msObjectId: randomUUID(), email: address("autre.personne"), displayName: "Autre Personne" });
    expect(neighbour.actor).toBeNull();
    // Bonne adresse, mais depuis une autre organisation Microsoft : aucun accès.
    const impostor = await signInAs({ msTenantId: randomUUID(), msObjectId: randomUUID(), email: imported, displayName: "Usurpateur" });
    expect(impostor.actor).toBeNull();
    // Bonne adresse, bonne organisation : accès avec les rôles attribués.
    const colleague = await signInAs({ msTenantId: tenant, msObjectId: randomUUID(), email: imported, displayName: "Nouvelle Collègue" });
    expect(colleague.actor).toMatchObject({ schoolId: admin.schoolId, roles: ["enseignant"] });
  });

  it("attribue les cycles seulement aux rôles concernés et ignore un cycle d'une autre école", async () => {
    const admin = await person(world, "a-admin");
    const adminB = await person(world, "b-admin");
    const [cycleA] = await asActor(admin, (db) => db.query<{ id: string }>("select id from cycles where school_id = $1 order by name limit 1", [admin.schoolId]));
    const [cycleB] = await asActor(adminB, (db) => db.query<{ id: string }>("select id from cycles where school_id = $1 limit 1", [adminB.schoolId]));
    const [cpe, prof] = [address("cpe"), address("prof")];

    let id = await asActor(admin, (db) => createListImport(db, admin, cpe));
    await asActor(admin, (db) => confirmImport(db, admin, id, { emails: [cpe], roles: ["vie_scolaire"], cycleIds: [cycleA.id, cycleB.id] }));
    id = await asActor(admin, (db) => createListImport(db, admin, prof));
    await asActor(admin, (db) => confirmImport(db, admin, id, { emails: [prof], roles: ["enseignant"], cycleIds: [cycleA.id] }));

    const members = await asActor(admin, (db) => listMembers(db, admin));
    expect(members.find((m) => m.email === cpe)?.cycleIds).toEqual([cycleA.id]);
    expect(members.find((m) => m.email === prof)?.cycleIds).toEqual([]);
  });

  it("refuse une liste vide, trop longue, sans rôle ou sans personne cochée", async () => {
    const admin = await person(world, "a-admin");
    await expectAppError(asActor(admin, (db) => createListImport(db, admin, "rien d'exploitable")), "invalide");
    const tooMany = Array.from({ length: 301 }, (_, i) => `personne${i}@cedres.example`).join("\n");
    await expectAppError(asActor(admin, (db) => createListImport(db, admin, tooMany)), "invalide");

    const email = address("sans.role");
    const id = await asActor(admin, (db) => createListImport(db, admin, email));
    await expectAppError(asActor(admin, (db) => confirmImport(db, admin, id, { emails: [email], roles: [] })), "invalide");
    await expectAppError(asActor(admin, (db) => confirmImport(db, admin, id, { emails: [], roles: ["enseignant"] })), "invalide");
    await expectAppError(asActor(admin, (db) => confirmImport(db, admin, id, { emails: [email], roles: ["super_admin"] })), "invalide");
    await expectAppError(asActor(admin, (db) => confirmImport(db, admin, id, { emails: ["absente@cedres.example"], roles: ["enseignant"] })), "invalide");
    const members = await asActor(admin, (db) => listMembers(db, admin));
    expect(members.map((m) => m.email)).not.toContain(email);
  });

  it("est réservé à l'administrateur local", async () => {
    for (const key of ["a-enseignant", "a-chef", "a-adjoint", "a-direction"]) {
      const actor = await person(world, key);
      await expectAppError(asActor(actor, (db) => createListImport(db, actor, "x.y@cedres.example")), "non_autorise");
    }
    const admin = await person(world, "a-admin");
    const id = await asActor(admin, (db) => createListImport(db, admin, address("reservee")));
    const chef = await person(world, "a-chef");
    await expectAppError(asActor(chef, (db) => getImport(db, chef, id)), "non_autorise");
    await expectAppError(asActor(chef, (db) => confirmImport(db, chef, id, { emails: ["x@y.example"], roles: ["admin"] })), "non_autorise");
  });

  it("reste invisible et inutilisable depuis une autre école (école B)", async () => {
    const admin = await person(world, "a-admin");
    const adminB = await person(world, "b-admin");
    const email = address("ecole.a");
    const id = await asActor(admin, (db) => createListImport(db, admin, email));

    await expectAppError(asActor(adminB, (db) => getImport(db, adminB, id)), "introuvable");
    await expectAppError(asActor(adminB, (db) => confirmImport(db, adminB, id, { emails: [email], roles: ["admin"] })), "introuvable");
    await asActor(adminB, (db) => discardImport(db, adminB, id));
    // Politique d'isolation de la base : même une requête directe ne voit rien et n'écrit rien.
    expect(await asActor(adminB, (db) => db.query("select id from member_imports"))).toEqual([]);
    expect(await asActor(adminB, (db) => db.query("delete from member_imports where id = $1 returning id", [id]))).toEqual([]);
    await expect(
      asActor(adminB, (db) =>
        db.query(
          "insert into member_imports (school_id, created_by, source, label, expires_at) values ($1, $2, 'liste', 'x', now() + interval '1 hour')",
          [admin.schoolId, adminB.memberId],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    expect((await asActor(adminB, (db) => listMembers(db, adminB))).map((m) => m.email)).not.toContain(email);
    // La proposition de l'école A est intacte.
    expect((await asActor(admin, (db) => getImport(db, admin, id))).entries).toHaveLength(1);
  });

  it("expire, se remplace et s'abandonne : aucune liste ne traîne", async () => {
    const admin = await person(world, "a-admin");
    const first = await asActor(admin, (db) => createListImport(db, admin, address("premiere")));
    const second = await asActor(admin, (db) => createListImport(db, admin, address("seconde")));
    // Une nouvelle proposition remplace la précédente du même administrateur.
    await expectAppError(asActor(admin, (db) => getImport(db, admin, first)), "introuvable");

    await asActor(admin, (db) => db.query("update member_imports set expires_at = now() - interval '1 minute' where id = $1", [second]));
    await expectAppError(asActor(admin, (db) => getImport(db, admin, second)), "introuvable");
    await expectAppError(asActor(admin, (db) => confirmImport(db, admin, second, { emails: ["a@b.example"], roles: ["enseignant"] })), "introuvable");
    // Le contrôle quotidien supprime les propositions expirées.
    await withDb({ schoolId: admin.schoolId }, (db) => db.query("update schools set daily_run_on = null where id = $1", [admin.schoolId]));
    expect(await runDailyJobs(admin.schoolId, admin.school.timezone)).toBe(true);
    expect(await asActor(admin, (db) => db.query("select id from member_imports where school_id = $1", [admin.schoolId]))).toEqual([]);

    const third = await asActor(admin, (db) => createListImport(db, admin, address("troisieme")));
    await asActor(admin, (db) => discardImport(db, admin, third));
    expect(await asActor(admin, (db) => db.query("select id from member_imports where school_id = $1", [admin.schoolId]))).toEqual([]);
  });
});

describe("lecture de l'annuaire (Microsoft Graph simulé)", () => {
  it("liste les groupes de la personne, sans les rôles d'annuaire ni les entrées malformées", async () => {
    fake.myGroups = [
      { "@odata.type": "#microsoft.graph.group", id: TEAM, displayName: "Équipe sciences", mail: "sciences@cedres.example" },
      { "@odata.type": "#microsoft.graph.directoryRole", id: randomUUID(), displayName: "Rôle d'annuaire" },
      { "@odata.type": "#microsoft.graph.group", id: "pas-un-identifiant", displayName: "Malformé" },
      { "@odata.type": "#microsoft.graph.group", id: HUGE, displayName: "  Administration\n ", mail: null },
    ];
    const groups = await listMyGroups(FAKE_GRAPH_TOKEN);
    expect(groups).toEqual([
      { id: HUGE, name: "Administration", mail: null },
      { id: TEAM, name: "Équipe sciences", mail: "sciences@cedres.example" },
    ]);
    expect(fake.graphCalls[0].authorization).toBe(`Bearer ${FAKE_GRAPH_TOKEN}`);
  });

  it("cherche un groupe par son nom avec l'en-tête exigé, sans laisser la saisie modifier la requête", async () => {
    fake.searchResults = [{ id: TEAM, displayName: "Équipe sciences", mail: null }];
    expect(await searchGroups(FAKE_GRAPH_TOKEN, 'sciences" OR "mail:*')).toHaveLength(1);
    const call = fake.graphCalls[0];
    expect(call.consistency).toBe("eventual");
    expect(decodeURIComponent(call.path)).toContain('$search="displayName:sciences OR mail:*" OR "mail:sciences OR mail:*"');
    expect(await searchGroups(FAKE_GRAPH_TOKEN, "a")).toEqual([]);
  });

  it("lit les membres page par page : identifiant de connexion, sans invités, sous-groupes ni doublons", async () => {
    fake.pageSize = 2;
    fake.members.set(TEAM, [
      user("Karim Haddad", "Karim.Haddad@Cedres.example"),
      user("Invitée Externe", "invitee_ailleurs.example#EXT#@cedres.onmicrosoft.example"),
      { "@odata.type": "#microsoft.graph.group", id: randomUUID(), displayName: "Sous-groupe" },
      user("Léa Martin", "lea.martin@cedres.example"),
      user("Karim (doublon)", "karim.haddad@cedres.example"),
      user("Sans adresse", ""),
      { "@odata.type": "#microsoft.graph.device", id: randomUUID(), displayName: "Tablette" },
    ]);
    const { entries, skipped } = await listGroupMembers(FAKE_GRAPH_TOKEN, TEAM);
    expect(entries).toEqual([
      { email: "karim.haddad@cedres.example", displayName: "Karim Haddad" },
      { email: "lea.martin@cedres.example", displayName: "Léa Martin" },
    ]);
    expect(skipped).toBe(5);
    expect(fake.graphCalls).toHaveLength(4);
  });

  it("refuse un groupe de plus de 300 membres (population, liste d'élèves)", async () => {
    fake.groups.set(HUGE, { id: HUGE, displayName: "Tous les élèves" });
    fake.members.set(HUGE, Array.from({ length: 301 }, (_, i) => user(`Élève ${i}`, `eleve${i}@cedres.example`)));
    await expect(listGroupMembers(FAKE_GRAPH_TOKEN, HUGE)).rejects.toMatchObject({ kind: "trop_grand" });
  });

  it("n'envoie jamais le jeton à un autre serveur que l'annuaire", async () => {
    const stranger = await startFakeMicrosoft();
    try {
      fake.members.set(TEAM, [user("Karim Haddad", "karim.haddad@cedres.example")]);
      fake.foreignNextLink = `${stranger.base}/graph/v1.0/groups/${TEAM}/members`;
      stranger.members.set(TEAM, []);
      await expect(listGroupMembers(FAKE_GRAPH_TOKEN, TEAM)).rejects.toMatchObject({ kind: "indisponible" });
      expect(stranger.graphCalls).toEqual([]);
    } finally {
      await stranger.close();
    }
  });

  it("traduit un refus de Microsoft en consigne claire, et un groupe inconnu en « introuvable »", async () => {
    await expect(getGroup(FAKE_GRAPH_TOKEN, randomUUID())).rejects.toMatchObject({ kind: "introuvable" });
    await expect(getGroup(FAKE_GRAPH_TOKEN, "../me")).rejects.toMatchObject({ kind: "introuvable" });
    fake.graphStatus = 403;
    await expect(listMyGroups(FAKE_GRAPH_TOKEN)).rejects.toThrow(/GroupMember\.Read\.All/);
    fake.graphStatus = 500;
    await expect(listMyGroups(FAKE_GRAPH_TOKEN)).rejects.toMatchObject({ kind: "indisponible" });
  });
});

// ── Parcours complet par les routes ──────────────────────────────────────────

const ORIGIN = "http://localhost:3000";

async function signInBrowser(key: string, school: "a" | "b" = "a") {
  const profile = world.profiles[key];
  const signed = await signInAs(profile, world[school].schoolId);
  jar.set("ps_session", signed.token);
  fake.identity = { tid: profile.msTenantId, oid: profile.msObjectId, preferred_username: profile.email, name: profile.displayName };
  return profile;
}

/** Départ vers Microsoft : renvoie l'URL de consentement et le cookie d'attente. */
async function start(query = "") {
  const response = await startDirectory(new NextRequest(`${ORIGIN}/api/auth/microsoft/annuaire${query}`));
  return { response, location: response.headers.get("location") ?? "", oidc: response.cookies.get("ps_oidc")?.value ?? "" };
}

/** Retour de Microsoft : appelle la route de retour avec le cookie d'attente. */
async function comeBack(location: string, oidc: string) {
  const url = fake.authorize(location);
  const response = await callback(
    new NextRequest(`${ORIGIN}/api/auth/microsoft/callback${url.search}`, { headers: { cookie: `ps_oidc=${encodeURIComponent(oidc)}` } }),
  );
  return { response, target: new URL(response.headers.get("location") ?? "") };
}

describe("import depuis un groupe Microsoft 365 (parcours complet, Microsoft simulé)", () => {
  it("demande les autorisations d'annuaire seulement ici, pour le compte de l'administrateur connecté", async () => {
    const profile = await signInBrowser("a-admin");
    const { location, oidc } = await start();
    const url = new URL(location);
    expect(url.origin).toBe(fake.base);
    expect(url.searchParams.get("scope")).toBe("openid profile email GroupMember.Read.All User.ReadBasic.All");
    expect(url.searchParams.get("login_hint")).toBe(profile.email);
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/microsoft/callback`);
    const pending = JSON.parse(oidc) as PendingLogin;
    expect(pending.directory).toEqual({});
    expect(pending.next).toBe("/parametres/membres");
  });

  it("propose les groupes, puis les membres du groupe choisi, puis autorise les personnes cochées", async () => {
    await signInBrowser("a-admin");
    const admin = await person(world, "a-admin");
    const [one, two] = [address("membre.un"), address("membre.deux")];
    fake.myGroups = [{ "@odata.type": "#microsoft.graph.group", id: TEAM, displayName: "Équipe sciences", mail: null }];
    fake.members.set(TEAM, [user("Membre Un", one), user("Membre Deux", two), user("Karim Haddad", world.profiles["a-enseignant"].email)]);

    // 1. Choix du groupe.
    let step = await start();
    let back = await comeBack(step.location, step.oidc);
    expect(back.target.pathname).toMatch(/^\/parametres\/membres\/import\/[0-9a-f-]{36}$/);
    // Ce passage ne touche pas à la session et efface le cookie d'attente.
    expect(back.response.cookies.get("ps_session")).toBeUndefined();
    expect(back.response.cookies.get("ps_oidc")?.value).toBe("");
    const choice = await asActor(admin, (db) => getImport(db, admin, back.target.pathname.split("/").pop()!));
    expect(choice.groups).toEqual([{ id: TEAM, name: "Équipe sciences", mail: null }]);
    expect(choice.entries).toEqual([]);

    // 2. Membres du groupe : toujours rien d'autorisé.
    step = await start(`?groupe=${TEAM}`);
    expect((JSON.parse(step.oidc) as PendingLogin).directory).toEqual({ groupId: TEAM });
    back = await comeBack(step.location, step.oidc);
    const importId = back.target.pathname.split("/").pop()!;
    const proposal = await asActor(admin, (db) => getImport(db, admin, importId));
    expect(proposal.label).toBe("Groupe Microsoft 365 « Équipe sciences »");
    expect(proposal.entries.map((e) => [e.email, e.alreadyMember])).toEqual([
      [world.profiles["a-enseignant"].email, true],
      [two, false],
      [one, false],
    ]);
    expect((await asActor(admin, (db) => listMembers(db, admin))).map((m) => m.email)).not.toContain(one);

    // 3. Confirmation : une seule personne cochée.
    expect(await asActor(admin, (db) => confirmImport(db, admin, importId, { emails: [one], roles: ["enseignant"] }))).toEqual({ created: 1, alreadyMembers: 0 });
    const emails = (await asActor(admin, (db) => listMembers(db, admin))).map((m) => m.email);
    expect(emails).toContain(one);
    expect(emails).not.toContain(two);

    // Le jeton Microsoft n'est enregistré nulle part.
    const stored = await withDb({ schoolId: admin.schoolId }, (db) =>
      db.query<{ dump: string }>("select coalesce(string_agg(data::text, ' '), '') as dump from audit_log where school_id = $1", [admin.schoolId]),
    );
    expect(stored[0].dump).not.toContain(FAKE_GRAPH_TOKEN);
  });

  it("refuse un retour de Microsoft pour un autre compte que celui de la session", async () => {
    const profile = await signInBrowser("a-admin");
    const { location, oidc } = await start();
    fake.identity = { ...fake.identity, oid: randomUUID() };
    let back = await comeBack(location, oidc);
    expect(back.target.pathname).toBe("/parametres/membres");
    expect(back.target.searchParams.get("erreur")).toMatch(/n'est pas celui avec lequel vous êtes connecté/);

    // Même personne annoncée, mais depuis une autre organisation Microsoft.
    const again = await start();
    fake.identity = { tid: randomUUID(), oid: profile.msObjectId, preferred_username: profile.email, name: profile.displayName };
    back = await comeBack(again.location, again.oidc);
    expect(back.target.searchParams.get("erreur")).toMatch(/n'est pas celui avec lequel vous êtes connecté/);
    expect(fake.graphCalls).toEqual([]);
  });

  it("n'est ouvert ni à un autre rôle, ni sans session, et ne lit alors jamais l'annuaire", async () => {
    // Un administrateur prépare un départ, puis la session devient celle d'une cheffe d'établissement.
    await signInBrowser("a-admin");
    const { location, oidc } = await start();
    await signInBrowser("a-chef");
    expect((await start()).response.status).toBe(404);
    let back = await comeBack(location, oidc);
    expect(back.target.pathname).toBe("/");
    expect(back.target.searchParams.get("erreur")).toMatch(/session a expiré/);

    jar.clear();
    const anonymous = await start();
    expect(anonymous.response.status).toBe(307);
    expect(anonymous.location).toBe(`${ORIGIN}/`);
    back = await comeBack(location, oidc);
    expect(back.target.pathname).toBe("/");
    expect(fake.graphCalls).toEqual([]);
  });

  it("explique le consentement manquant, le groupe trop grand et le groupe inconnu, sans rien enregistrer", async () => {
    await signInBrowser("a-admin");
    const admin = await person(world, "a-admin");
    await asActor(admin, (db) => db.query("delete from member_imports where school_id = $1", [admin.schoolId]));

    // Refus de Microsoft à l'étape de consentement.
    let step = await start();
    let response = await callback(
      new NextRequest(`${ORIGIN}/api/auth/microsoft/callback?error=access_denied&state=${(JSON.parse(step.oidc) as PendingLogin).state}`, {
        headers: { cookie: `ps_oidc=${encodeURIComponent(step.oidc)}` },
      }),
    );
    expect(new URL(response.headers.get("location")!).searchParams.get("erreur")).toMatch(/GroupMember\.Read\.All/);

    // Refus de l'annuaire lui-même.
    fake.graphStatus = 403;
    step = await start();
    let back = await comeBack(step.location, step.oidc);
    expect(back.target.pathname).toBe("/parametres/membres");
    expect(back.target.searchParams.get("erreur")).toMatch(/GroupMember\.Read\.All/);
    fake.graphStatus = null;

    // Groupe trop grand.
    fake.groups.set(HUGE, { id: HUGE, displayName: "Tous les élèves" });
    fake.members.set(HUGE, Array.from({ length: 301 }, (_, i) => user(`Élève ${i}`, `eleve${i}@cedres.example`)));
    step = await start(`?groupe=${HUGE}`);
    back = await comeBack(step.location, step.oidc);
    expect(back.target.searchParams.get("erreur")).toMatch(/plus de 300 membres/);

    // Groupe inconnu.
    step = await start(`?groupe=${randomUUID()}`);
    back = await comeBack(step.location, step.oidc);
    expect(back.target.searchParams.get("erreur")).toMatch(/introuvable/);
    response = back.response;
    expect(response.cookies.get("ps_session")).toBeUndefined();

    expect(await asActor(admin, (db) => db.query("select id from member_imports where school_id = $1", [admin.schoolId]))).toEqual([]);
  });

  it("l'administrateur de l'école B ne peut pas lire l'annuaire au nom de l'école A", async () => {
    // Session de l'école B, mais Microsoft annonce l'organisation de l'école A.
    await signInBrowser("b-admin", "b");
    const { location, oidc } = await start();
    const a = world.profiles["a-admin"];
    fake.identity = { tid: a.msTenantId, oid: a.msObjectId, preferred_username: a.email, name: a.displayName };
    const back = await comeBack(location, oidc);
    expect(back.target.searchParams.get("erreur")).toMatch(/n'est pas celui avec lequel vous êtes connecté/);
    expect(fake.graphCalls).toEqual([]);
  });

  it("une proposition construite pour un groupe garde au plus 300 personnes valides", async () => {
    const admin = await person(world, "a-admin");
    const group = { id: TEAM, name: "Équipe", mail: null };
    const entries = [
      { email: "Valide@Cedres.example", displayName: "  Valide  " },
      { email: "pas une adresse", displayName: "x" },
      { email: "valide@cedres.example", displayName: "Doublon" },
    ];
    const id = await asActor(admin, (db) => createGroupMembersImport(db, admin, group, { entries, skipped: 0 }));
    const proposal = await asActor(admin, (db) => getImport(db, admin, id));
    expect(proposal.entries).toEqual([{ email: "valide@cedres.example", displayName: "Valide", alreadyMember: false }]);
    expect(proposal.skipped).toBe(2);
    const many = Array.from({ length: 301 }, (_, i) => ({ email: `p${i}@cedres.example`, displayName: `P ${i}` }));
    await expectAppError(asActor(admin, (db) => createGroupMembersImport(db, admin, group, { entries: many, skipped: 0 })), "invalide");
  });
});
