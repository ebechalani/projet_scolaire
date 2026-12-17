// Rôle « Proviseur adjoint » : attribution, étape de visa, lecture des dossiers
// déposés et limites — sur une vraie base PostgreSQL, sans aucun appel externe.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asActor, type Actor } from "@/server/actor";
import { closePool, withDb } from "@/server/db";
import { actorOf, decideAs, draftFiche, submitAs } from "@/server/demo/builder";
import { ROLE_LABELS, VISA_ROLES } from "@/domain/referentiel";
import { inviteMember, listMembers, updateMember } from "@/server/services/members";
import { listProjects } from "@/server/services/projects";
import { canViewVieScolaire, countPendingDisruptions, handleDisruption, listDisruptions } from "@/server/services/vie-scolaire";
import { cancelProject, getDossier } from "@/server/services/workflow";
import { loadRules, saveRule } from "@/server/services/workflow-config";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let admin: Actor;
let karim: Actor;
let adjoint: Actor;
let chef: Actor;

const evenement = (title: string, startDate: string) =>
  museumVisit(world, { title, actionType: "evenement", startDate, equipe: "Deux enseignants et la vie scolaire.", budgetStatus: "gratuit", budgetLines: [] });

beforeAll(async () => {
  world = await createWorld();
  admin = await person(world, "a-admin");
  karim = await person(world, "a-enseignant");
  adjoint = await person(world, "a-adjoint");
  chef = await person(world, "a-chef");
  // Circuit par défaut de l'école A : proviseur adjoint, puis chef d'établissement.
  await asActor(admin, async (db) => {
    const rule = (await loadRules(db, admin.schoolId)).find((r) => r.isDefault)!;
    await saveRule(db, admin, {
      id: rule.id, name: rule.name, actionType: null, cycleId: null, budgetMode: "indifferent",
      criterion: null, currency: null, amountMin: null, amountMax: null,
      steps: [
        { role: "proviseur_adjoint", memberId: null, label: "Visa du proviseur adjoint" },
        { role: "chef_etablissement", memberId: null, label: "Visa du chef d'établissement" },
      ],
    });
  });
});

afterAll(async () => {
  await closePool();
});

describe("rôle « Proviseur adjoint »", () => {
  it("figure parmi les rôles attribuables et les rôles de visa", () => {
    expect(ROLE_LABELS.proviseur_adjoint).toBe("Proviseur adjoint");
    expect(VISA_ROLES).toContain("proviseur_adjoint");
  });

  it("s'attribue à un membre, seul ou avec d'autres rôles, et se retire", async () => {
    expect(adjoint.roles).toEqual(["proviseur_adjoint"]);
    const id = await asActor(admin, (db) =>
      inviteMember(db, admin, { email: `adjointe.${world.tag}@cedres.example`, displayName: "Adjointe invitée", roles: ["proviseur_adjoint", "enseignant"], cycleIds: [] }),
    );
    const invited = (await asActor(admin, (db) => listMembers(db, admin))).find((m) => m.id === id)!;
    expect([...invited.roles].sort()).toEqual(["enseignant", "proviseur_adjoint"]);
    await asActor(admin, (db) => updateMember(db, admin, id, { displayName: "Adjointe invitée", roles: ["enseignant"], cycleIds: [] }));
    const updated = (await asActor(admin, (db) => listMembers(db, admin))).find((m) => m.id === id)!;
    expect(updated.roles).toEqual(["enseignant"]);
  });

  it("porte une étape du circuit : la fiche lui arrive, il valide, puis le chef d'établissement", async () => {
    const id = await draftFiche(karim, evenement("Journée portes ouvertes", "2027-04-13"));
    await submitAs(karim, id);
    const depose = await asActor(adjoint, (db) => getDossier(db, adjoint, id));
    expect(depose.steps.map((s) => [s.role, s.status])).toEqual([["proviseur_adjoint", "recue"], ["chef_etablissement", "a_venir"]]);
    expect(depose.current?.step.role).toBe("proviseur_adjoint");
    expect(depose.current?.canDecide).toBe(true);
    expect(depose.current?.approvers).toEqual(["Fadi Sleiman"]);
    const aValider = await asActor(adjoint, (db) => listProjects(db, adjoint, "a-valider", {}));
    expect(aValider.map((p) => p.id)).toContain(id);

    // Le chef d'établissement ne peut pas décider à la place du proviseur adjoint.
    const vuParLeChef = await asActor(chef, (db) => getDossier(db, chef, id));
    expect(vuParLeChef.current?.canDecide).toBe(false);
    await expect(decideAs(chef, id, "valider")).rejects.toThrow();

    await decideAs(adjoint, id, "valider", "Accord du proviseur adjoint.");
    const apres = await asActor(chef, (db) => getDossier(db, chef, id));
    expect(apres.steps.map((s) => s.status)).toEqual(["validee", "recue"]);
    await decideAs(chef, id, "valider", "Accord.");
    const fin = await asActor(karim, (db) => getDossier(db, karim, id));
    expect(fin.project.core.status).toBe("validee");
  });

  it("lit tous les dossiers déposés de son établissement, mais aucun brouillon", async () => {
    const depose = await draftFiche(karim, museumVisit(world, { title: "Sortie déposée lue par l'adjoint", startDate: "2027-05-11" }));
    await submitAs(karim, depose);
    const brouillon = await draftFiche(karim, evenement("Brouillon non déposé", "2027-05-18"));
    const dossier = await asActor(adjoint, (db) => getDossier(db, adjoint, depose));
    expect(dossier.project.core.id).toBe(depose);
    // Circuit à trois visas sans étape pour lui : il lit, il ne décide pas.
    expect(dossier.current?.step.role).toBe("direction_cycle");
    expect(dossier.current?.canDecide).toBe(false);
    await expectAppError(asActor(adjoint, (db) => getDossier(db, adjoint, brouillon)), "introuvable");
    const toutes = await asActor(adjoint, (db) => listProjects(db, adjoint, "toutes", {}));
    expect(toutes.map((p) => p.id)).toContain(depose);
    expect(toutes.map((p) => p.id)).not.toContain(brouillon);
  });

  it("ne valide jamais sa propre demande, même en cumulant les rôles", async () => {
    await asActor(admin, (db) => updateMember(db, admin, karim.memberId, { displayName: karim.displayName, roles: ["enseignant", "proviseur_adjoint"], cycleIds: [] }));
    const karimPlus = await actorOf(world.profiles["a-enseignant"], world.a.schoolId);
    const id = await draftFiche(karimPlus, evenement("Événement de l'adjoint enseignant", "2027-06-01"));
    await submitAs(karimPlus, id);
    const sien = await asActor(karimPlus, (db) => getDossier(db, karimPlus, id));
    expect(sien.current?.canDecide).toBe(false);
    expect(sien.current?.blockedReason).toContain("votre propre demande");
    await expect(decideAs(karimPlus, id, "valider")).rejects.toThrow();
    // Un autre proviseur adjoint, lui, peut intervenir.
    await decideAs(adjoint, id, "valider");
    await asActor(admin, (db) => updateMember(db, admin, karim.memberId, { displayName: karim.displayName, roles: ["enseignant"], cycleIds: [] }));
  });

  it("n'annule pas une action : cela reste réservé à l'équipe et au chef d'établissement", async () => {
    const id = await draftFiche(karim, evenement("Événement non annulable par l'adjoint", "2027-06-08"));
    await submitAs(karim, id);
    await expectAppError(asActor(adjoint, (db) => cancelProject(db, adjoint, id, "Essai")), "non_autorise");
  });

  it("consulte le suivi de la vie scolaire pour tous les cycles, sans pouvoir y saisir un traitement", async () => {
    const P1 = "7c8d2e3f-0000-4000-8000-000000000001";
    const id = await draftFiche(karim, {
      ...evenement("Forum des métiers", "2027-06-15"),
      perturbations: [
        { id: P1, date: "2027-06-15", startTime: "10:00", endTime: "11:00", classId: world.a.classes["4e B"], teacherId: karim.memberId, teacherName: "", subject: "SVT", needsReplacement: true, note: "" },
      ],
    });
    await submitAs(karim, id);
    expect(canViewVieScolaire(adjoint)).toBe(true);
    const [suivi] = (await asActor(adjoint, (db) => listDisruptions(db, adjoint, { from: "2027-01-01" }))).filter((p) => p.projectId === id);
    expect(suivi.lines).toHaveLength(1);
    expect(suivi.lines[0].needsReplacement).toBe(true);
    // Il lit, mais seule la vie scolaire indique qu'un remplacement est prévu.
    await expectAppError(
      asActor(adjoint, (db) => handleDisruption(db, adjoint, { projectId: id, disruptionId: P1, status: "remplacement_prevu", note: "Par moi" })),
      "non_autorise",
    );
    expect(await asActor(adjoint, (db) => countPendingDisruptions(db, adjoint))).toBe(0);
    // Un enseignant, lui, n'y accède toujours pas.
    await expectAppError(asActor(karim, (db) => listDisruptions(db, karim)), "non_autorise");
  });

  it("n'ouvre aucun dossier d'un autre établissement", async () => {
    const sarah = await person(world, "b-enseignante");
    const id = await draftFiche(sarah, {
      title: "Sortie de l'école B", actionType: "sortie", nature: "pedagogique", schoolYearId: world.b.yearId,
      objectifs: "Découverte.", classIds: [Object.values(world.b.classes)[0]], headcount: 20, description: "Visite.",
      location: "Site", startDate: "2027-03-16", startTime: "09:00", endTime: "12:00", transport: "À pied",
      meetingPoint: "Cour du collège", budgetStatus: "gratuit", budgetLines: [],
    });
    await submitAs(sarah, id);
    await expectAppError(asActor(adjoint, (db) => getDossier(db, adjoint, id)), "introuvable");
    const toutes = await asActor(adjoint, (db) => listProjects(db, adjoint, "toutes", {}));
    expect(toutes.map((p) => p.id)).not.toContain(id);
  });

  it("la base refuse toute valeur de rôle inconnue", async () => {
    await expect(
      withDb({ schoolId: admin.schoolId, userId: admin.userId }, (db) =>
        db.query("update memberships set roles = array['proviseur']::text[] where school_id = $1 and id = $2", [admin.schoolId, adjoint.memberId]),
      ),
    ).rejects.toThrow(/memberships_roles_check/);
  });
});
