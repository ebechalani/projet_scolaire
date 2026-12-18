// Suites de la réunion de relecture, sur une vraie base PostgreSQL et sans
// aucun appel externe : circuit « vie scolaire → proviseur adjoint → service
// financier », fiche à date à confirmer, événements de l'établissement et leur
// programme, liste de contrôle déduite de la fiche.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayIn } from "@/domain/dates";
import { emptyFiche, type FicheData } from "@/domain/fiche";
import { asActor, type Actor } from "@/server/actor";
import type { AiProvider, TaskContext } from "@/server/ai";
import { closePool, withDb } from "@/server/db";
import { decideAs, draftFiche, submitAs } from "@/server/demo/builder";
import { prepareDocument } from "@/server/services/documents";
import { getEvent, listEvents, prepareEventProgramme } from "@/server/services/events";
import { updateMember } from "@/server/services/members";
import { createDraft, listCalendar, listEventActions, listProjects, loadProject, saveFiche } from "@/server/services/projects";
import { loadReferentials, saveRefItem } from "@/server/services/referentials";
import { acceptProposal, listProjectTasks, proposeTasks } from "@/server/services/tasks";
import { getDossier, markRealized, openRevision, seesFinanceNotes } from "@/server/services/workflow";
import { saveRule } from "@/server/services/workflow-config";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let admin: Actor;
let karim: Actor;
let lea: Actor;
let cpe: Actor;
let adjoint: Actor;
let finance: Actor;
let chef: Actor;
let direction: Actor;
let sarah: Actor;
let adminB: Actor;
let francophonie = "";
let eventB = "";
let competence = "";

const evenement = (title: string, overrides: Partial<FicheData> = {}) =>
  museumVisit(world, {
    title, actionType: "evenement", startDate: "2027-03-16", startTime: "10:00", endTime: "11:00", location: "Salle polyvalente",
    transport: "", meetingPoint: "", budgetStatus: "gratuit", budgetLines: [], ...overrides,
  });

function fakeProvider(overrides: Partial<AiProvider> = {}): AiProvider {
  return {
    model: "modele-de-test",
    async ping() {},
    async writeDocument() {
      return "Texte de test suffisamment long pour être accepté comme proposition de document.";
    },
    async proposeTasks() {
      return [];
    },
    async rewrite(selection) {
      return selection;
    },
    ...overrides,
  };
}

const itemId = async (actor: Actor, kind: string, label: string) =>
  (await asActor(actor, (db) => loadReferentials(db, actor))).items.find((i) => i.kind === kind && i.label === label)!.id;

beforeAll(async () => {
  world = await createWorld();
  admin = await person(world, "a-admin");
  karim = await person(world, "a-enseignant");
  lea = await person(world, "a-enseignante2");
  cpe = await person(world, "a-vie-scolaire");
  adjoint = await person(world, "a-adjoint");
  finance = await person(world, "a-finance");
  chef = await person(world, "a-chef");
  direction = await person(world, "a-direction");
  sarah = await person(world, "b-enseignante");
  adminB = await person(world, "b-admin");

  await asActor(admin, async (db) => {
    // Le circuit décrit en réunion : dates par la vie scolaire, proviseur adjoint, puis une personne du service financier.
    await saveRule(db, admin, {
      name: "Événement — dates, proviseur adjoint, service financier",
      actionType: "evenement", cycleId: null, budgetMode: "indifferent", criterion: null, currency: null, amountMin: null, amountMax: null,
      steps: [
        { role: "vie_scolaire", memberId: null, label: "Validation des dates" },
        { role: "proviseur_adjoint", memberId: null, label: "Visa du proviseur adjoint" },
        { role: null, memberId: finance.memberId, label: "Visa du service financier" },
      ],
    });
    await saveRefItem(db, admin, { kind: "evenement", label: "Semaine de la francophonie", description: "Du 15 au 19 mars" });
    await saveRefItem(db, admin, { kind: "competence", label: "S'exprimer à l'oral" });
  });
  await asActor(adminB, (db) => saveRefItem(db, adminB, { kind: "evenement", label: "Fête de l'école B" }));
  francophonie = await itemId(admin, "evenement", "Semaine de la francophonie");
  competence = await itemId(admin, "competence", "S'exprimer à l'oral");
  eventB = await itemId(adminB, "evenement", "Fête de l'école B");
});

afterAll(async () => {
  await closePool();
});

describe("circuit : vie scolaire (dates) → proviseur adjoint → service financier", () => {
  let id = "";

  it("avant le dépôt, la vie scolaire ne voit pas le brouillon", async () => {
    id = await draftFiche(karim, evenement("Concours d'éloquence"));
    await expectAppError(asActor(cpe, (db) => getDossier(db, cpe, id)), "introuvable");
  });

  it("au dépôt, la fiche arrive d'abord à la vie scolaire, seule à pouvoir décider", async () => {
    await submitAs(karim, id);
    const dossier = await asActor(cpe, (db) => getDossier(db, cpe, id));
    expect(dossier.steps.map((s) => [s.label, s.status])).toEqual([
      ["Validation des dates", "recue"],
      ["Visa du proviseur adjoint", "a_venir"],
      ["Visa du service financier", "a_venir"],
    ]);
    expect(dossier.current?.canDecide).toBe(true);
    expect((await asActor(cpe, (db) => listProjects(db, cpe, "a-valider", {}))).map((p) => p.id)).toContain(id);
    // La vie scolaire lit la fiche, mais pas les remarques du service financier.
    expect(seesFinanceNotes(cpe, dossier.access)).toBe(false);

    for (const other of [adjoint, finance, chef]) {
      const seen = await asActor(other, (db) => getDossier(db, other, id));
      expect(seen.current?.canDecide).toBe(false);
      await expect(decideAs(other, id, "valider")).rejects.toThrow();
    }
  });

  it("chaque étape n'est sollicitée qu'une fois la précédente accordée, jusqu'à la personne nommée du service financier", async () => {
    await decideAs(cpe, id, "valider", "Dates compatibles avec le calendrier des classes.");
    let dossier = await asActor(adjoint, (db) => getDossier(db, adjoint, id));
    expect(dossier.steps.map((s) => s.status)).toEqual(["validee", "recue", "a_venir"]);
    expect(dossier.current?.canDecide).toBe(true);
    await expect(decideAs(finance, id, "valider")).rejects.toThrow();

    await decideAs(adjoint, id, "valider", "Accord.");
    dossier = await asActor(finance, (db) => getDossier(db, finance, id));
    expect(dossier.steps.map((s) => s.status)).toEqual(["validee", "validee", "recue"]);
    expect(dossier.current?.approvers).toEqual([finance.displayName]);
    await decideAs(finance, id, "valider", "Pas de dépense.");
    expect((await asActor(karim, (db) => getDossier(db, karim, id))).project.core.status).toBe("validee");
  });

  it("une vie scolaire limitée à un autre cycle ne voit ni ne vise la fiche", async () => {
    const other = await draftFiche(karim, evenement("Tournoi d'échecs", { startDate: "2027-03-23" }));
    await submitAs(karim, other);
    await asActor(admin, (db) => updateMember(db, admin, cpe.memberId, { displayName: cpe.displayName, roles: ["vie_scolaire"], cycleIds: [world.a.cycles["Primaire"]] }));
    try {
      const primaire = await person(world, "a-vie-scolaire");
      await expectAppError(asActor(primaire, (db) => getDossier(db, primaire, other)), "introuvable");
      await expect(decideAs(primaire, other, "valider")).rejects.toThrow();
      expect((await asActor(primaire, (db) => listProjects(db, primaire, "a-valider", {}))).map((p) => p.id)).not.toContain(other);
    } finally {
      await asActor(admin, (db) => updateMember(db, admin, cpe.memberId, { displayName: cpe.displayName, roles: ["vie_scolaire"], cycleIds: [] }));
    }
    const everywhere = await person(world, "a-vie-scolaire");
    expect((await asActor(everywhere, (db) => getDossier(db, everywhere, other))).current?.canDecide).toBe(true);
  });

  it("un enseignant qui a aussi le rôle « vie scolaire » ne valide jamais sa propre demande", async () => {
    await asActor(admin, (db) => updateMember(db, admin, lea.memberId, { displayName: lea.displayName, roles: ["enseignant", "vie_scolaire"], cycleIds: [] }));
    try {
      const both = await person(world, "a-enseignante2");
      const own = await draftFiche(both, evenement("Atelier d'écriture", { startDate: "2027-03-24" }));
      await submitAs(both, own);
      const dossier = await asActor(both, (db) => getDossier(db, both, own));
      expect(dossier.current?.step.role).toBe("vie_scolaire");
      expect(dossier.current?.canDecide).toBe(false);
      await expect(decideAs(both, own, "valider")).rejects.toThrow();
      // Sa collègue de la vie scolaire, elle, peut décider.
      await decideAs(cpe, own, "valider", "Dates validées.");
    } finally {
      await asActor(admin, (db) => updateMember(db, admin, lea.memberId, { displayName: lea.displayName, roles: ["enseignant"], cycleIds: [] }));
    }
  });

  it("sans étape qui lui soit confiée, la vie scolaire ne lit pas le dossier ; l'autre école ne voit rien", async () => {
    // Une sortie suit un autre circuit, sans étape « vie scolaire ».
    const sortie = await draftFiche(karim, museumVisit(world, { title: "Sortie sans visa de la vie scolaire", startDate: "2027-05-11" }));
    await submitAs(karim, sortie);
    await expectAppError(asActor(cpe, (db) => getDossier(db, cpe, sortie)), "introuvable");
    for (const intruder of [sarah, adminB]) {
      await expectAppError(asActor(intruder, (db) => getDossier(db, intruder, id)), "introuvable");
      await expect(decideAs(intruder, id, "valider")).rejects.toThrow();
    }
  });
});

describe("fiche déposée avec une date à confirmer", () => {
  let id = "";

  it("se dépose pour une validation de principe, sans apparaître au calendrier", async () => {
    id = await draftFiche(karim, evenement("Rencontre avec un écrivain", {
      startDate: null, startTime: null, endTime: null, datePending: true, datePendingNote: "courant avril", eventId: francophonie,
    }));
    await submitAs(karim, id);
    const calendar = await asActor(karim, (db) => listCalendar(db, karim, "2027-01-01", "2027-12-31"));
    expect(calendar.map((e) => e.id)).not.toContain(id);
    // Elle figure en revanche dans son événement, à part, avec la période envisagée.
    const actions = await asActor(lea, (db) => listEventActions(db, lea, francophonie));
    expect(actions.find((a) => a.id === id)).toMatchObject({ startDate: null, pendingNote: "courant avril", canOpen: false });
  });

  it("validée sur le principe, elle ne peut pas être déclarée réalisée tant que la date manque", async () => {
    for (const validator of [cpe, adjoint, finance]) await decideAs(validator, id, "valider", "Accord de principe.");
    expect((await asActor(karim, (db) => getDossier(db, karim, id))).project.core.status).toBe("validee");
    await expectAppError(asActor(karim, (db) => markRealized(db, karim, id)), "conflit");
    // La prochaine action annoncée n'invite pas à réaliser une action sans date.
    const mine = await asActor(karim, (db) => listProjects(db, karim, "mes-fiches", {}));
    expect(mine.find((p) => p.id === id)?.nextAction).toMatch(/^Fixer la date/);
  });

  it("une fois la date fixée en révision, le circuit repart de la validation des dates", async () => {
    await asActor(karim, (db) => openRevision(db, karim, id, "La date est maintenant fixée avec l'écrivain."));
    const { fiche } = await asActor(karim, (db) => loadProject(db, karim, id));
    await asActor(karim, (db) =>
      saveFiche(db, karim, id, { ...fiche, datePending: false, datePendingNote: "", startDate: "2027-04-13", startTime: "14:00", endTime: "15:30" }),
    );
    await submitAs(karim, id);
    const dossier = await asActor(cpe, (db) => getDossier(db, cpe, id));
    expect(dossier.project.core.currentVersion).toBe(2);
    const current = dossier.steps.filter((s) => s.versionNo === 2);
    expect(current.map((s) => [s.label, s.status])).toEqual([
      ["Validation des dates", "recue"],
      ["Visa du proviseur adjoint", "a_venir"],
      ["Visa du service financier", "a_venir"],
    ]);
    const calendar = await asActor(lea, (db) => listCalendar(db, lea, "2027-04-01", "2027-04-30", { eventId: francophonie }));
    expect(calendar.find((e) => e.id === id)).toMatchObject({ startDate: "2027-04-13", eventLabel: "Semaine de la francophonie", kind: "previsionnel" });
  });
});

describe("événements de l'établissement", () => {
  let ouverture = "";
  let dictee = "";
  let brouillon = "";

  it("une fiche se rattache à un événement dès sa création ; la date de préparation est celle du jour", async () => {
    ouverture = await asActor(karim, (db) => createDraft(db, karim, { title: "Ouverture de la semaine", eventId: francophonie }));
    const created = await asActor(karim, (db) => loadProject(db, karim, ouverture));
    expect(created.fiche.eventId).toBe(francophonie);
    expect(created.fiche.preparation).toBe(todayIn(karim.school.timezone));
    await asActor(karim, (db) =>
      saveFiche(db, karim, ouverture, {
        ...emptyFiche(), ...evenement("Ouverture de la semaine", { startDate: "2027-03-15", startTime: "08:30", endTime: "09:00", location: "Cour" }),
        eventId: francophonie, competenceIds: [competence], communicationNeeds: ["affiche", "affiche", "photos"], notesInternes: "REMARQUE-CONFIDENTIELLE",
      }),
    );
    const saved = await asActor(karim, (db) => loadProject(db, karim, ouverture));
    expect(saved.fiche).toMatchObject({ eventId: francophonie, competenceIds: [competence], communicationNeeds: ["affiche", "photos"] });
    await submitAs(karim, ouverture);

    dictee = await draftFiche(lea, { ...evenement("Dictée francophone", { startDate: "2027-03-17", classIds: [world.a.classes["6e A"]] }), eventId: francophonie });
    await submitAs(lea, dictee);
    brouillon = await draftFiche(lea, { ...evenement("Projet encore en brouillon", { startDate: "2027-03-18" }), eventId: francophonie });
  });

  it("écarte l'événement ou la compétence d'un autre établissement, ou un élément d'une autre liste", async () => {
    const { fiche } = await asActor(karim, (db) => loadProject(db, karim, ouverture));
    await expectAppError(asActor(karim, (db) => createDraft(db, karim, { title: "Intrusion", eventId: eventB })), "invalide");
    // À l'enregistrement, comme pour les autres listes, une référence étrangère est écartée sans être enregistrée.
    const other = await draftFiche(karim, evenement("Fiche de contrôle"));
    const saved = async (patch: Partial<FicheData>) => {
      await asActor(karim, (db) => saveFiche(db, karim, other, { ...fiche, title: "Fiche de contrôle", ...patch }));
      return (await asActor(karim, (db) => loadProject(db, karim, other))).fiche;
    };
    expect((await saved({ eventId: eventB })).eventId).toBeNull();
    expect((await saved({ eventId: competence })).eventId).toBeNull();
    expect((await saved({ competenceIds: [francophonie, competence] })).competenceIds).toEqual([competence]);
    expect((await saved({ eventId: francophonie })).eventId).toBe(francophonie);
    // Rien de l'école B n'est rattaché à une fiche de l'école A.
    expect(await asActor(adminB, (db) => listEventActions(db, adminB, eventB))).toEqual([]);
  });

  it("regroupe les actions de l'événement dans l'ordre chronologique, avec les seules informations du calendrier", async () => {
    // Un collègue sans lien avec les dossiers voit l'intitulé et le créneau, pas le dossier.
    const { event, actions } = await asActor(direction, (db) => getEvent(db, direction, francophonie));
    expect(event.label).toBe("Semaine de la francophonie");
    const dated = actions.filter((a) => a.startDate !== null).map((a) => a.title);
    expect(dated.slice(0, 2)).toEqual(["Ouverture de la semaine", "Dictée francophone"]);
    // Le brouillon de Léa n'apparaît que pour elle.
    expect(actions.map((a) => a.id)).not.toContain(brouillon);
    expect((await asActor(lea, (db) => getEvent(db, lea, francophonie))).actions.map((a) => a.id)).toContain(brouillon);
    expect(JSON.stringify(actions)).not.toContain("REMARQUE-CONFIDENTIELLE");

    const summary = (await asActor(karim, (db) => listEvents(db, karim))).find((e) => e.id === francophonie)!;
    expect(summary.from).toBe("2027-03-15");
    expect(summary.actionCount).toBeGreaterThanOrEqual(2);
  });

  it("l'autre établissement ne voit ni l'événement ni ses actions, y compris par lien direct et dans la base", async () => {
    await expectAppError(asActor(sarah, (db) => getEvent(db, sarah, francophonie)), "introuvable");
    await expectAppError(asActor(sarah, (db) => prepareEventProgramme(db, sarah, francophonie, null)), "introuvable");
    expect((await asActor(sarah, (db) => listEvents(db, sarah))).map((e) => e.label)).toEqual(["Fête de l'école B"]);
    expect(await asActor(sarah, (db) => listEventActions(db, sarah, francophonie))).toEqual([]);
    expect(await asActor(sarah, (db) => listEventActions(db, sarah))).toEqual([]);
    await expectAppError(asActor(sarah, (db) => getEvent(db, sarah, "pas-un-identifiant")), "introuvable");
    // Politique d'isolation de la base : la colonne ajoutée ne crée aucune fuite.
    const rows = await withDb({ userId: sarah.userId, schoolId: sarah.schoolId }, (db) =>
      db.query<{ n: string }>("select count(*) as n from projects where event_id = $1", [francophonie]),
    );
    expect(Number(rows[0].n)).toBe(0);
  });

  it("le programme établi sans IA reprend les actions déposées, jamais les brouillons", async () => {
    const programme = await asActor(lea, (db) => prepareEventProgramme(db, lea, francophonie, null));
    expect(programme).toMatchObject({ origin: "gabarit", model: null, title: "Programme — Semaine de la francophonie" });
    expect(programme.content.indexOf("Ouverture de la semaine")).toBeLessThan(programme.content.indexOf("Dictée francophone"));
    expect(programme.content).toContain("- 8 h 30 – 9 h : Ouverture de la semaine");
    expect(programme.content).toContain("sous réserve de validation");
    expect(programme.content).not.toContain("Projet encore en brouillon");
  });

  it("avec une IA, seules des informations de niveau calendrier partent : ni nom, ni remarque interne, ni brouillon", async () => {
    const sent: { kind: string; data: Record<string, unknown> }[] = [];
    const provider = fakeProvider({
      async writeDocument(kind, data) {
        sent.push({ kind, data });
        return "PROGRAMME — Semaine de la francophonie\nLundi : ouverture de la semaine dans la cour.";
      },
    });
    const programme = await asActor(karim, (db) => prepareEventProgramme(db, karim, francophonie, provider));
    expect(programme).toMatchObject({ origin: "ia", model: "modele-de-test" });
    expect(sent).toHaveLength(1);
    expect(sent[0].kind).toBe("programme_evenement");
    const text = JSON.stringify(sent[0].data);
    expect(text).toContain("Ouverture de la semaine");
    for (const secret of ["REMARQUE-CONFIDENTIELLE", "NOTE-INTERNE", "Projet encore en brouillon", karim.displayName, lea.displayName]) {
      expect(text).not.toContain(secret);
    }
  });

  it("un événement sans action déposée ne sollicite pas l'IA", async () => {
    await asActor(admin, (db) => saveRefItem(db, admin, { kind: "evenement", label: "Journée portes ouvertes" }));
    const empty = await itemId(admin, "evenement", "Journée portes ouvertes");
    let called = false;
    const provider = fakeProvider({
      async writeDocument() {
        called = true;
        return "";
      },
    });
    const programme = await asActor(karim, (db) => prepareEventProgramme(db, karim, empty, provider));
    expect(called).toBe(false);
    expect(programme.origin).toBe("gabarit");
    expect(programme.content).toContain("Aucune action");
  });
});

describe("liste de contrôle déduite de la fiche", () => {
  let id = "";

  beforeAll(async () => {
    id = await draftFiche(karim, evenement("Soirée des talents", {
      startDate: "2027-05-20", communicationNeeds: ["affiche", "note_interne"], infoInterne: "CONTENU-DE-LA-NOTE : le gymnase est fermé l'après-midi.",
      locaux: "Gymnase", materiel: "Sonorisation",
    }));
  });

  it("sans IA, chaque besoin de la fiche devient une proposition ; rien n'existe avant l'accord", async () => {
    const result = await asActor(karim, (db) => proposeTasks(db, karim, id, "agent", null));
    expect(result.origin).toBe("regles");
    const titles = result.proposals.map((p) => p.title);
    expect(titles).toEqual(expect.arrayContaining(["Faire réaliser l'affiche", "Préparer la note d'information interne", "Réserver et préparer les locaux", "Préparer le matériel"]));
    expect((await asActor(karim, (db) => listProjectTasks(db, karim, id))).tasks).toHaveLength(0);

    // « Tout accepter » : chaque proposition est acceptée telle qu'affichée, par un membre de l'équipe.
    for (const p of result.proposals) {
      await asActor(karim, (db) => acceptProposal(db, karim, id, { title: p.title, description: p.description, assigneeId: null, validatorId: null, dueDate: p.dueDate, suggestedRole: p.role }, "regles"));
    }
    const { tasks } = await asActor(karim, (db) => listProjectTasks(db, karim, id));
    expect(tasks).toHaveLength(result.proposals.length);
    // Les tâches déjà créées ne sont pas proposées une seconde fois.
    expect((await asActor(karim, (db) => proposeTasks(db, karim, id, "agent", null))).proposals).toEqual([]);
    // Seule l'équipe du projet prépare la liste.
    await expectAppError(asActor(lea, (db) => proposeTasks(db, lea, id, "agent", null)), "introuvable");
  });

  it("avec une IA, le contexte reste réduit : besoins cochés oui, contenu de la note interne non", async () => {
    const seen: TaskContext[] = [];
    const provider = fakeProvider({
      async proposeTasks(context) {
        seen.push(context);
        return [{ titre: "Vérifier la sonorisation", description: "Essai la veille.", jours_avant: 1, role: null }];
      },
    });
    const result = await asActor(karim, (db) => proposeTasks(db, karim, id, "agent", provider));
    expect(result.proposals).toEqual([{ title: "Vérifier la sonorisation", description: "Essai la veille.", dueDate: "2027-05-19", role: null }]);
    expect(seen[0]).toMatchObject({ besoins_de_communication: ["Affiche", "Note d'information interne"], note_interne_a_diffuser: true, locaux: "Gymnase" });
    const text = JSON.stringify(seen[0]);
    expect(text).not.toContain("CONTENU-DE-LA-NOTE");
    expect(text).not.toContain("NOTE-INTERNE-CONFIDENTIELLE");
    expect(text).not.toContain(karim.displayName);
  });

  it("la note au personnel reprend les éléments internes ; la circulaire aux familles, jamais", async () => {
    const note = await asActor(karim, (db) => prepareDocument(db, karim, id, "note_personnel", null));
    expect(note.content).toContain("Informations pour les équipes :");
    expect(note.content).toContain("le gymnase est fermé l'après-midi");
    const circulaire = await asActor(karim, (db) => prepareDocument(db, karim, id, "circulaire", null));
    expect(circulaire.content).not.toContain("CONTENU-DE-LA-NOTE");

    const sent: { kind: string; data: Record<string, unknown> }[] = [];
    const provider = fakeProvider({
      async writeDocument(kind, data) {
        sent.push({ kind, data });
        return "Texte de test suffisamment long pour être accepté comme proposition de document.";
      },
    });
    await asActor(karim, (db) => prepareDocument(db, karim, id, "circulaire", provider));
    await asActor(karim, (db) => prepareDocument(db, karim, id, "message_familles", provider));
    await asActor(karim, (db) => prepareDocument(db, karim, id, "note_personnel", provider));
    expect(JSON.stringify(sent[0].data)).not.toContain("CONTENU-DE-LA-NOTE");
    expect(JSON.stringify(sent[1].data)).not.toContain("CONTENU-DE-LA-NOTE");
    expect(JSON.stringify(sent[2].data)).toContain("CONTENU-DE-LA-NOTE");
  });
});
