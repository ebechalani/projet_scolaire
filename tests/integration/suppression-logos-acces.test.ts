// Suppression définitive d'une fiche par l'administration locale, troisième
// logo de l'en-tête et entrée directe dans l'établissement lorsqu'il est le
// seul — sur une vraie base PostgreSQL, sans aucun appel externe.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asActor, type Actor } from "@/server/actor";
import { resolveSession, selectActiveSchool, signIn } from "@/server/auth/identity";
import { closePool, withDb } from "@/server/db";
import { draftFiche, submitAs, validateFully } from "@/server/demo/builder";
import { headerLogos, type ExportLogo } from "@/server/export/image";
import { prepareFicheExport, renderExport } from "@/server/services/exports";
import { listNotifications } from "@/server/services/notifications";
import { deleteProject, listDeletableProjects, listDeletions } from "@/server/services/project-deletion";
import { loadProject } from "@/server/services/projects";
import { getLogo, getSchoolSettings, parseLogoSlot, setLogo } from "@/server/services/referentials";
import { createTask } from "@/server/services/tasks";
import { getDossier } from "@/server/services/workflow";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let karim: Actor;
let rima: Actor;
let hala: Actor;
let georges: Actor;
let nadine: Actor;
let omar: Actor;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

beforeAll(async () => {
  world = await createWorld();
  karim = await person(world, "a-enseignant");
  rima = await person(world, "a-direction");
  hala = await person(world, "a-chef");
  georges = await person(world, "a-finance");
  nadine = await person(world, "a-admin");
  omar = await person(world, "b-admin");
});

afterAll(async () => {
  await closePool();
});

/** Compte les lignes d'une table rattachées à la fiche, dans le contexte de l'école A. */
const rowsOf = (table: string, projectId: string) =>
  withDb({ schoolId: world.a.schoolId }, async (db) => Number((await db.one<{ n: string }>(`select count(*) as n from ${table} where project_id = $1`, [projectId])).n));

describe("suppression définitive d'une fiche", () => {
  let projectId: string;
  const title = "Sortie à supprimer";

  beforeAll(async () => {
    projectId = await draftFiche(karim, museumVisit(world, { title, startDate: "2027-04-06" }));
    await submitAs(karim, projectId);
    await validateFully([rima, georges, hala], projectId);
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Réserver le bus", description: "", assigneeId: null, validatorId: null, dueDate: null }));
  });

  it("n'est ouverte qu'à l'administrateur local de l'établissement, avec un motif", async () => {
    // Ni l'organisateur d'une fiche déposée, ni le chef d'établissement.
    await expectAppError(asActor(karim, (db) => deleteProject(db, karim, projectId, "Je n'en veux plus.")), "non_autorise");
    await expectAppError(asActor(hala, (db) => deleteProject(db, hala, projectId, "Décision de la direction.")), "non_autorise");
    await expectAppError(asActor(karim, (db) => listDeletableProjects(db, karim)), "non_autorise");
    // L'administrateur d'une autre école obtient la même réponse que pour une fiche inexistante.
    await expectAppError(asActor(omar, (db) => deleteProject(db, omar, projectId, "Tentative depuis l'école B.")), "introuvable");
    await expectAppError(asActor(omar, (db) => deleteProject(db, omar, randomUUID(), "Fiche inexistante.")), "introuvable");
    await expectAppError(asActor(nadine, (db) => deleteProject(db, nadine, "pas-un-identifiant", "Identifiant mal formé.")), "introuvable");
    // Motif obligatoire.
    await expectAppError(asActor(nadine, (db) => deleteProject(db, nadine, projectId, "  ok ")), "invalide");
    await expectAppError(asActor(nadine, (db) => deleteProject(db, nadine, projectId, "x".repeat(501))), "invalide");
    expect((await asActor(karim, (db) => loadProject(db, karim, projectId))).core.title).toBe(title);
  });

  it("montre à l'administrateur de quoi reconnaître la fiche, sans lui ouvrir le dossier", async () => {
    const listed = await asActor(nadine, (db) => listDeletableProjects(db, nadine, "à supprimer"));
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: projectId, title, organizerName: karim.displayName, deposited: true });
    expect(Object.keys(listed[0]).sort()).toEqual(["archived", "deposited", "id", "organizerName", "startDate", "status", "statusLabel", "title", "updatedAt"]);
    // La recherche porte aussi sur l'organisateur ; l'école B ne voit rien de l'école A.
    expect((await asActor(nadine, (db) => listDeletableProjects(db, nadine, karim.displayName))).some((p) => p.id === projectId)).toBe(true);
    expect((await asActor(omar, (db) => listDeletableProjects(db, omar))).some((p) => p.id === projectId)).toBe(false);
    // Lister n'est pas lire : le contenu du dossier reste fermé à l'administrateur.
    await expectAppError(asActor(nadine, (db) => getDossier(db, nadine, projectId)), "introuvable");
  });

  it("emporte tout le dossier, consigne la décision et prévient l'organisateur", async () => {
    expect(await rowsOf("project_versions", projectId)).toBeGreaterThan(0);
    expect(await rowsOf("tasks", projectId)).toBe(1);

    await asActor(nadine, (db) => deleteProject(db, nadine, projectId, "  Fiche de test créée par erreur.  "));

    await expectAppError(asActor(karim, (db) => loadProject(db, karim, projectId)), "introuvable");
    for (const table of ["project_versions", "approval_steps", "project_events", "budget_lines", "tasks", "notifications"]) {
      expect(await rowsOf(table, projectId), table).toBe(0);
    }
    expect((await asActor(nadine, (db) => listDeletableProjects(db, nadine))).some((p) => p.id === projectId)).toBe(false);

    const records = await asActor(nadine, (db) => listDeletions(db, nadine));
    expect(records[0]).toMatchObject({ title, organizerName: karim.displayName, by: nadine.displayName, reason: "Fiche de test créée par erreur." });
    expect(records[0].status).toBeTruthy();
    // Le journal est propre à l'établissement.
    expect(await asActor(omar, (db) => listDeletions(db, omar))).toEqual([]);
    await expectAppError(asActor(karim, (db) => listDeletions(db, karim)), "non_autorise");

    const notice = (await asActor(karim, (db) => listNotifications(db, karim))).find((n) => n.kind === "fiche_supprimee");
    expect(notice?.title).toBe(`Fiche supprimée : ${title}`);
    expect(notice?.body).toContain("Fiche de test créée par erreur.");
    // Une seconde tentative ne trouve plus rien.
    await expectAppError(asActor(nadine, (db) => deleteProject(db, nadine, projectId, "Seconde tentative.")), "introuvable");
  });

  it("ne prévient personne quand l'administrateur supprime sa propre fiche", async () => {
    const both = { ...nadine };
    await withDb({ system: true }, (db) => db.query("update memberships set roles = array['admin', 'enseignant'] where id = $1", [nadine.memberId]));
    const teacherAdmin = await person(world, "a-admin");
    const own = await draftFiche(teacherAdmin, museumVisit(world, { title: "Brouillon de l'administratrice", startDate: "2027-04-13" }));
    await asActor(teacherAdmin, (db) => deleteProject(db, teacherAdmin, own, "Brouillon inutile."));
    expect((await asActor(teacherAdmin, (db) => listNotifications(db, teacherAdmin))).some((n) => n.kind === "fiche_supprimee")).toBe(false);
    await withDb({ system: true }, (db) => db.query("update memberships set roles = $2 where id = $1", [nadine.memberId, both.roles]));
  });
});

describe("troisième logo de l'en-tête", () => {
  it("se règle comme le second : administrateur local, type réel contrôlé, propre à l'établissement", async () => {
    await expectAppError(asActor(karim, (db) => setLogo(db, karim, { data: PNG, mime: "image/png" }, "troisieme")), "non_autorise");
    await expectAppError(asActor(nadine, (db) => setLogo(db, nadine, { data: Buffer.from("<svg onload=alert(1)>"), mime: "image/png" }, "troisieme")), "invalide");
    await asActor(nadine, (db) => setLogo(db, nadine, { data: PNG, mime: "application/octet-stream" }, "troisieme"));

    expect((await asActor(karim, (db) => getLogo(db, karim, "troisieme")))?.mime).toBe("image/png");
    expect(await asActor(karim, (db) => getLogo(db, karim))).toBeNull();
    expect(await asActor(karim, (db) => getLogo(db, karim, "partenaire"))).toBeNull();
    expect(await asActor(omar, (db) => getLogo(db, omar, "troisieme"))).toBeNull();
    expect(await asActor(nadine, (db) => getSchoolSettings(db, nadine))).toMatchObject({ hasLogo: false, hasPartnerLogo: false, hasThirdLogo: true });
    expect((await asActor(omar, (db) => getSchoolSettings(db, omar))).hasThirdLogo).toBe(false);
  });

  it("figure dans les exports Word et PDF avec un, deux ou trois logos", async () => {
    const projectId = await draftFiche(karim, museumVisit(world, { title: "Musée — trois logos", startDate: "2027-05-04" }));
    for (const slots of [["troisieme"], ["troisieme", "partenaire"], ["troisieme", "partenaire", "principal"]] as const) {
      for (const slot of slots) await asActor(nadine, (db) => setLogo(db, nadine, { data: PNG, mime: "image/png" }, slot));
      const prepared = await asActor(karim, (db) => prepareFicheExport(db, karim, projectId));
      expect(prepared.thirdLogo).toMatchObject({ type: "png", width: 1, height: 1 });
      expect(Boolean(prepared.partnerLogo)).toBe(slots.length >= 2);
      expect(Boolean(prepared.logo)).toBe(slots.length === 3);
      expect((await renderExport(prepared, "docx")).data.subarray(0, 2).toString("latin1")).toBe("PK");
      expect((await renderExport(prepared, "pdf")).data.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    }
    for (const slot of ["troisieme", "partenaire", "principal"] as const) await asActor(nadine, (db) => setLogo(db, nadine, null, slot));
    expect((await asActor(karim, (db) => prepareFicheExport(db, karim, projectId))).thirdLogo).toBeNull();
  });

  it("place le troisième logo au centre seulement quand le côté droit est déjà pris", () => {
    const logo = (name: string): ExportLogo => ({ data: Buffer.from(name), type: "png", width: 1, height: 1 });
    const [main, second, third] = [logo("a"), logo("b"), logo("c")];
    expect(headerLogos(main, second, third)).toEqual({ left: main, center: third, right: second });
    expect(headerLogos(main, null, third)).toEqual({ left: main, center: null, right: third });
    expect(headerLogos(null, second, third)).toEqual({ left: null, center: third, right: second });
    expect(headerLogos(main, second, null)).toEqual({ left: main, center: null, right: second });
    expect(headerLogos(main, null, null)).toEqual({ left: main, center: null, right: null });
  });

  it("ramène tout emplacement inconnu au logo principal", () => {
    expect(parseLogoSlot("troisieme")).toBe("troisieme");
    expect(parseLogoSlot("partenaire")).toBe("partenaire");
    for (const value of [null, undefined, "", "logo_data", "third_logo_data; drop table schools"]) expect(parseLogoSlot(value)).toBe("principal");
  });
});

describe("entrée dans l'établissement après la connexion", () => {
  it("ouvre directement le seul établissement utilisable, sans choix préalable", async () => {
    const { token } = await signIn(world.profiles["a-enseignant"]);
    const session = await resolveSession(token);
    expect(session?.memberships).toHaveLength(1);
    expect(session?.actor?.schoolId).toBe(world.a.schoolId);
  });

  it("laisse sans espace actif la personne qui n'en a aucun", async () => {
    const { token } = await signIn(world.profiles["a-sans-acces"]);
    expect((await resolveSession(token))?.actor).toBeNull();
  });

  it("attend un choix explicite quand la personne est autorisée dans plusieurs établissements", async () => {
    const profile = world.profiles["a-enseignant"];
    const first = await signIn(profile);
    // Second rattachement actif, posé directement en base : le choix ne doit jamais être deviné.
    await withDb({ schoolId: world.b.schoolId }, (db) =>
      db.query(
        `insert into memberships (school_id, user_id, email, display_name, roles, status, activated_at)
         values ($1, $2, $3, $4, array['enseignant'], 'actif', now())`,
        [world.b.schoolId, first.userId, profile.email.toLowerCase(), profile.displayName],
      ),
    );
    const { token } = await signIn(profile);
    const session = await resolveSession(token);
    expect(session?.memberships).toHaveLength(2);
    expect(session?.actor).toBeNull();
    expect(await selectActiveSchool(token, world.b.schoolId)).toBe(true);
    expect((await resolveSession(token))?.actor?.schoolId).toBe(world.b.schoolId);
    // Un établissement suspendu ne compte pas : il reste un seul espace utilisable, ouvert directement.
    await withDb({ platformAdmin: true }, (db) => db.query("update schools set status = 'suspendue' where id = $1", [world.b.schoolId]));
    const again = await signIn(profile);
    expect((await resolveSession(again.token))?.actor?.schoolId).toBe(world.a.schoolId);
    await withDb({ platformAdmin: true }, (db) => db.query("update schools set status = 'active' where id = $1", [world.b.schoolId]));
    await withDb({ schoolId: world.b.schoolId }, (db) => db.query("delete from memberships where school_id = $1 and user_id = $2", [world.b.schoolId, first.userId]));
  });
});
