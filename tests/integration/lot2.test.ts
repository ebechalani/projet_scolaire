// Deuxième lot : agent IA, tâches, pièces, exports, périodes du calendrier,
// vie scolaire et e-mails — sur une vraie base PostgreSQL, sans aucun appel externe.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asActor, type Actor } from "@/server/actor";
import type { AiProvider, TaskContext } from "@/server/ai";
import { closePool, withDb } from "@/server/db";
import { decideAs, draftFiche, submitAs } from "@/server/demo/builder";
import { addAttachment, deleteAttachment, getAttachment, listAttachments } from "@/server/services/attachments";
import { getDocument, listDocuments, prepareDocument, rewriteDocumentSelection, saveDocument } from "@/server/services/documents";
import {
  configuredTransport,
  getEmailActivity,
  retryFailedEmails,
  runDailyJobs,
  sendPendingEmails,
  setEmailEnabled,
  setMyEmailPreference,
  type EmailMessage,
  type EmailTransport,
} from "@/server/services/emails";
import { prepareDocumentExport, prepareFicheExport, renderExport } from "@/server/services/exports";
import { listNotifications } from "@/server/services/notifications";
import { deletePeriod, grantException, listPeriods, savePeriod } from "@/server/services/periods";
import { loadProject, saveFiche } from "@/server/services/projects";
import {
  acceptProposal,
  addTaskComment,
  countMyTasks,
  createTask,
  deleteTask,
  listMyTasks,
  listProjectTasks,
  notifyOverdueTasks,
  proposeTasks,
  saveTaskTemplate,
  setTaskStatus,
  updateTask,
} from "@/server/services/tasks";
import { countPendingDisruptions, handleDisruption, listDisruptions } from "@/server/services/vie-scolaire";
import { cancelProject, getDossier, getVersionSnapshot, saveFinance, submitProject } from "@/server/services/workflow";
import type { FicheData } from "@/domain/fiche";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";
import { getLogo, setLogo } from "@/server/services/referentials";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let karim: Actor;
let lea: Actor;
let rima: Actor;
let hala: Actor;
let georges: Actor;
let sami: Actor;
let nadine: Actor;
let sarah: Actor;
let omar: Actor;

beforeAll(async () => {
  world = await createWorld();
  karim = await person(world, "a-enseignant");
  lea = await person(world, "a-enseignante2");
  rima = await person(world, "a-direction");
  hala = await person(world, "a-chef");
  georges = await person(world, "a-finance");
  sami = await person(world, "a-vie-scolaire");
  nadine = await person(world, "a-admin");
  sarah = await person(world, "b-enseignante");
  omar = await person(world, "b-admin");
}, 120_000);

afterAll(async () => {
  await closePool();
});

/** Intervention gratuite d'une heure : circuit court (un visa de la direction du cycle). */
function intervention(className: string, date: string, overrides: Partial<FicheData> = {}): Partial<FicheData> & { title: string } {
  return {
    title: `Intervention en ${className} le ${date}`,
    actionType: "intervention",
    nature: "pedagogique",
    schoolYearId: world.a.yearId,
    objectifs: "Découvrir un métier scientifique.",
    classIds: [world.a.classes[className]],
    headcount: 25,
    description: "Échange d'une heure avec une intervenante.",
    intervenants: "Une chercheuse invitée",
    roomId: world.a.items["salle:CDI"],
    startDate: date,
    startTime: "10:00",
    endTime: "11:00",
    budgetStatus: "gratuit",
    ...overrides,
  };
}

const notificationsOf = (actor: Actor) => asActor(actor, (db) => listNotifications(db, actor, 200));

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

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< >>\n%%EOF\n", "latin1");

describe("Scénario 7 — document qui mentionne encore l'ancienne date", () => {
  it("signale le courrier resté au 9 février en montrant les deux valeurs, sans écraser le texte", async () => {
    const id = await draftFiche(karim, museumVisit(world, { title: "Musée — vérification du dossier", startDate: "2027-04-06" }));
    const proposal = await asActor(karim, (db) => prepareDocument(db, karim, id, "circulaire"));
    expect(proposal.content).toContain("6 avril 2027");
    // Correction humaine dans le texte, à conserver.
    const content = `${proposal.content}\n\nPensez à prévoir un pique-nique.`;
    const docId = await asActor(karim, (db) => saveDocument(db, karim, { projectId: id, kind: "circulaire", title: proposal.title, content, origin: proposal.origin }));
    let document = await asActor(karim, (db) => getDocument(db, karim, id, docId));
    expect(document.needsReview).toBe(false);
    expect(document.findings.filter((f) => f.level === "contradiction")).toHaveLength(0);

    const fiche = (await asActor(karim, (db) => loadProject(db, karim, id))).fiche;
    await asActor(karim, (db) => saveFiche(db, karim, id, { ...fiche, startDate: "2027-04-07", startTime: "08:30" }));

    document = await asActor(karim, (db) => getDocument(db, karim, id, docId));
    expect(document.needsReview).toBe(true);
    expect(document.content).toBe(content);
    const date = document.findings.find((f) => f.field === "date");
    expect(date?.level).toBe("contradiction");
    expect(date?.ficheValue).toContain("7 avril 2027");
    expect(date?.documentValue).toContain("6 avril 2027");
    const time = document.findings.find((f) => f.field === "horaire");
    expect(time?.level).toBe("contradiction");
    expect(time?.ficheValue).toContain("8 h 30");

    // Après correction et enregistrement, le document n'est plus signalé.
    const fixed = content.replaceAll("6 avril 2027", "7 avril 2027").replaceAll("8 h", "8 h 30");
    await asActor(karim, (db) => saveDocument(db, karim, { projectId: id, documentId: docId, kind: "circulaire", title: proposal.title, content: fixed, origin: "manuel" }));
    document = await asActor(karim, (db) => getDocument(db, karim, id, docId));
    expect(document.needsReview).toBe(false);
    expect(document.findings.filter((f) => f.field === "date" || f.field === "horaire")).toHaveLength(0);
    expect(document.content).toContain("pique-nique");
  });

  it("signale une classe, un lieu et un tarif qui ne sont pas ceux de la fiche", async () => {
    const id = await draftFiche(karim, museumVisit(world, { title: "Musée — écarts", startDate: "2027-04-13" }));
    const content = [
      "Madame, Monsieur,",
      "La classe de 4e A visitera le planétarium le mardi 13 avril 2027, de 8 h à 13 h.",
      "Lieu : Planétarium de la ville",
      "Participation des familles : 15 USD par élève.",
    ].join("\n");
    const docId = await asActor(karim, (db) => saveDocument(db, karim, { projectId: id, kind: "circulaire", title: "Circulaire", content, origin: "manuel" }));
    const { findings } = await asActor(karim, (db) => getDocument(db, karim, id, docId));
    const by = (field: string) => findings.find((f) => f.field === field);
    expect(by("classe")?.documentValue).toContain("4e A");
    expect(by("classe")?.ficheValue).toContain("4e B");
    expect(by("lieu")?.documentValue).toContain("Planétarium");
    expect(by("lieu")?.ficheValue).toContain("Musée des sciences");
    expect(by("tarif")?.documentValue).toContain("15");
    expect(by("tarif")?.ficheValue).toContain("10");
    expect(by("date")).toBeUndefined();
  });
});

describe("Agent IA — propositions soumises à l'accord de l'utilisateur", () => {
  let projectId: string;

  beforeAll(async () => {
    projectId = await draftFiche(karim, museumVisit(world, { title: "Musée — tâches", startDate: "2027-05-04", communication: "Article pour le site" }));
  });

  it("une tâche suggérée par l'IA n'est attribuée qu'après confirmation", async () => {
    const seen: TaskContext[] = [];
    const provider = fakeProvider({
      async proposeTasks(context) {
        seen.push(context);
        return [
          { titre: "Réserver le bus", description: "Confirmer l'horaire de départ.", jours_avant: 14, role: "finance" },
          { titre: "Désigner Léa Martin comme responsable", description: "", jours_avant: 9999, role: "inconnu" },
          { titre: "", description: "sans titre" },
        ];
      },
    });
    const before = (await notificationsOf(lea)).length;
    const result = await asActor(karim, (db) => proposeTasks(db, karim, projectId, "agent", provider));
    expect(result.origin).toBe("ia");
    expect(result.proposals.map((p) => p.title)).toEqual(["Réserver le bus", "Désigner Léa Martin comme responsable"]);
    // L'échéance est calculée localement ; une valeur aberrante n'en produit aucune.
    expect(result.proposals[0].dueDate).toBe("2027-04-20");
    expect(result.proposals[0].role).toBe("finance");
    expect(result.proposals[1].dueDate).toBeNull();
    expect(result.proposals[1].role).toBeNull();

    // Données minimisées : ni note interne, ni nom, ni montant.
    const sent = JSON.stringify(seen[0]);
    expect(sent).not.toContain("NOTE-INTERNE");
    expect(sent).not.toContain("Karim");
    expect(sent).not.toContain("120");

    // Rien n'existe tant que l'utilisateur n'a pas accepté.
    expect((await asActor(karim, (db) => listProjectTasks(db, karim, projectId))).tasks).toHaveLength(0);
    expect((await notificationsOf(lea)).length).toBe(before);
    expect((await asActor(lea, (db) => countMyTasks(db, lea))).open).toBe(0);

    const taskId = await asActor(karim, (db) =>
      acceptProposal(db, karim, projectId, { title: "Réserver le bus", description: "Confirmer l'horaire.", assigneeId: lea.memberId, dueDate: "2027-04-20" }, "ia"),
    );
    const { tasks } = await asActor(karim, (db) => listProjectTasks(db, karim, projectId));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].origin).toBe("ia");
    expect(tasks[0].assigneeName).toBe("Léa Martin");
    const received = (await notificationsOf(lea)).filter((n) => n.kind === "tache_affectee" && n.href.endsWith(taskId));
    expect(received).toHaveLength(1);
    const { events } = await asActor(karim, (db) => getDossier(db, karim, projectId));
    expect(events.some((e) => e.kind === "tache" && e.message?.includes("agent IA"))).toBe(true);
  });

  it("sans fournisseur ou en cas de panne, les règles locales prennent le relais", async () => {
    const offline = await asActor(karim, (db) => proposeTasks(db, karim, projectId, "agent", null));
    expect(offline.origin).toBe("regles");
    expect(offline.notice).toContain("règles de l'application");
    expect(offline.proposals.map((p) => p.title)).toContain("Diffuser la circulaire et recueillir les autorisations");
    const failing = fakeProvider({
      async proposeTasks() {
        throw new Error("panne");
      },
    });
    expect((await asActor(karim, (db) => proposeTasks(db, karim, projectId, "agent", failing))).origin).toBe("regles");
  });

  it("un voyage avec réunion des parents suggère la salle, le support et le programme", async () => {
    const id = await draftFiche(karim, {
      title: "Voyage à Byblos",
      actionType: "voyage",
      startDate: "2027-06-01",
      endDate: "2027-06-03",
      reunionParents: "oui",
      reunionDate: "2027-05-10",
    });
    const { proposals } = await asActor(karim, (db) => proposeTasks(db, karim, id, "agent", null));
    const titles = proposals.map((p) => p.title);
    expect(titles).toEqual(expect.arrayContaining(["Réserver la salle pour la réunion des parents", "Préparer le support de la réunion des parents", "Vérifier le programme"]));
    expect(proposals.find((p) => p.title.startsWith("Réserver la salle"))?.dueDate).toBe("2027-04-26");
  });

  it("les modèles de l'établissement restent des propositions à relire", async () => {
    await asActor(nadine, (db) => saveTaskTemplate(db, nadine, { actionType: "sortie", title: "Réserver le transport", daysBefore: 21 }));
    await asActor(nadine, (db) => saveTaskTemplate(db, nadine, { actionType: "voyage", title: "Réserver l'hébergement", daysBefore: 60 }));
    await expectAppError(asActor(karim, (db) => saveTaskTemplate(db, karim, { title: "Modèle interdit" })), "non_autorise");
    const count = (await asActor(karim, (db) => listProjectTasks(db, karim, projectId))).tasks.length;
    const result = await asActor(karim, (db) => proposeTasks(db, karim, projectId, "modeles"));
    expect(result.origin).toBe("modele");
    expect(result.proposals.map((p) => p.title)).toEqual(["Réserver le transport"]);
    expect(result.proposals[0].dueDate).toBe("2027-04-13");
    expect((await asActor(karim, (db) => listProjectTasks(db, karim, projectId))).tasks).toHaveLength(count);
    // L'école B ne voit pas les modèles de l'école A.
    const idB = await draftFiche(sarah, { title: "Sortie de l'école B", actionType: "sortie", startDate: "2027-05-04" });
    expect((await asActor(sarah, (db) => proposeTasks(db, sarah, idB, "modeles"))).proposals).toHaveLength(0);
  });

  it("seule l'équipe du projet demande des propositions ou prépare un document", async () => {
    await expectAppError(asActor(lea, (db) => proposeTasks(db, lea, projectId, "agent", null)), "introuvable");
    await expectAppError(asActor(sarah, (db) => proposeTasks(db, sarah, projectId, "agent", null)), "introuvable");
    await expectAppError(asActor(lea, (db) => prepareDocument(db, lea, projectId, "note_personnel")), "introuvable");
  });

  it("chaque type de document ne transmet que les données utiles à son destinataire", async () => {
    const id = await draftFiche(karim, museumVisit(world, {
      title: "Musée — minimisation",
      startDate: "2027-05-11",
      accompanistIds: [lea.memberId],
      coursPerturbes: "PRECISION-COURS-PERTURBES",
    }));
    const seen: Record<string, string> = {};
    const provider = fakeProvider({
      async writeDocument(kind, data) {
        seen[kind] = JSON.stringify(data);
        return "Texte de test suffisamment long pour être accepté comme proposition de document.";
      },
    });
    for (const kind of ["circulaire", "message_familles", "note_personnel", "programme"]) {
      const result = await asActor(karim, (db) => prepareDocument(db, karim, id, kind, provider));
      expect(result.origin).toBe("ia");
      expect(seen[kind]).not.toContain("NOTE-INTERNE");
      // Le détail du budget et la part de l'établissement ne sortent jamais.
      expect(seen[kind]).not.toContain("Transport en bus");
      expect(seen[kind]).not.toContain("360");
    }
    for (const family of ["circulaire", "message_familles"]) {
      expect(seen[family]).toContain("10 USD");
      expect(seen[family]).not.toContain("Léa Martin");
      expect(seen[family]).not.toContain("PRECISION-COURS-PERTURBES");
    }
    expect(seen.note_personnel).toContain("Léa Martin");
    expect(seen.note_personnel).toContain("PRECISION-COURS-PERTURBES");
    expect(seen.note_personnel).not.toContain("10 USD");
    expect(seen.programme).not.toContain("10 USD");
    // Rien n'est enregistré par une préparation.
    expect(await asActor(karim, (db) => listDocuments(db, karim, id))).toHaveLength(0);
    await expectAppError(asActor(karim, (db) => prepareDocument(db, karim, id, "tract")), "invalide");
  });

  it("les gabarits sans IA couvrent les quatre documents et laissent « [à compléter] »", async () => {
    const id = await draftFiche(karim, { title: "Sortie incomplète", actionType: "sortie", startDate: "2027-05-18" });
    for (const kind of ["circulaire", "message_familles", "note_personnel", "programme"]) {
      const result = await asActor(karim, (db) => prepareDocument(db, karim, id, kind, null));
      expect(result.origin, kind).toBe("gabarit");
      expect(result.content, kind).toContain("[à compléter]");
      expect(result.content, kind).toContain("18 mai 2027");
    }
  });

  it("la reformulation ne transmet que la sélection et ne modifie rien d'elle-même", async () => {
    const seen: string[] = [];
    const provider = fakeProvider({
      async rewrite(selection, mode) {
        seen.push(`${mode}:${selection}`);
        return "Passage reformulé.";
      },
    });
    const result = await asActor(karim, (db) => rewriteDocumentSelection(db, karim, projectId, "  Un passage à reformuler.  ", "simplifier", provider));
    expect(result.text).toBe("Passage reformulé.");
    expect(seen).toEqual(["simplifier:Un passage à reformuler."]);
    await expectAppError(asActor(karim, (db) => rewriteDocumentSelection(db, karim, projectId, "Un passage à reformuler.", "simplifier", null)), "invalide");
    await expectAppError(asActor(karim, (db) => rewriteDocumentSelection(db, karim, projectId, "court", "simplifier", provider)), "invalide");
    await expectAppError(asActor(karim, (db) => rewriteDocumentSelection(db, karim, projectId, "Un passage à reformuler.", "traduire", provider)), "invalide");
    await expectAppError(asActor(lea, (db) => rewriteDocumentSelection(db, lea, projectId, "Un passage à reformuler.", "simplifier", provider)), "introuvable");
  });
});

describe("Tâches collaboratives", () => {
  let projectId: string;
  let taskId: string;

  beforeAll(async () => {
    projectId = await draftFiche(karim, museumVisit(world, { title: "Musée — équipe", startDate: "2027-05-25" }));
  });

  it("le responsable et le validateur font avancer la tâche, chacun dans son rôle", async () => {
    await expectAppError(
      asActor(karim, (db) => createTask(db, karim, projectId, { title: "Tâche incohérente", assigneeId: lea.memberId, validatorId: lea.memberId })),
      "invalide",
    );
    await expectAppError(asActor(karim, (db) => createTask(db, karim, projectId, { title: "Tâche", assigneeId: sarah.memberId })), "invalide");
    taskId = await asActor(karim, (db) =>
      createTask(db, karim, projectId, { title: "Préparer le questionnaire de visite", assigneeId: lea.memberId, validatorId: karim.memberId, dueDate: "2027-05-20" }),
    );

    // Léa n'a pas accès au dossier (brouillon d'un collègue), mais voit sa tâche.
    await expectAppError(asActor(lea, (db) => getDossier(db, lea, projectId)), "introuvable");
    const mine = await asActor(lea, (db) => listMyTasks(db, lea));
    const task = mine.find((t) => t.id === taskId)!;
    expect(task.projectTitle).toBe("Musée — équipe");
    expect(task.canOpenProject).toBe(false);
    // Le responsable commence la tâche ou demande directement la vérification ; il ne la termine pas seul.
    expect(task.transitions).toEqual(["en_cours", "a_verifier"]);

    await asActor(lea, (db) => setTaskStatus(db, lea, taskId, "en_cours"));
    // Avec un validateur, le responsable ne peut pas terminer seul.
    await expectAppError(asActor(lea, (db) => setTaskStatus(db, lea, taskId, "terminee")), "non_autorise");
    await asActor(lea, (db) => setTaskStatus(db, lea, taskId, "a_verifier"));
    expect((await notificationsOf(karim)).some((n) => n.kind === "tache_a_verifier" && n.href.endsWith(taskId))).toBe(true);
    await asActor(lea, (db) => addTaskComment(db, lea, taskId, "Questionnaire prêt, à relire."));

    await asActor(karim, (db) => setTaskStatus(db, karim, taskId, "terminee"));
    const { tasks, progress } = await asActor(karim, (db) => listProjectTasks(db, karim, projectId));
    expect(tasks[0].status).toBe("terminee");
    expect(tasks[0].comments.map((c) => c.body)).toEqual(["Questionnaire prêt, à relire."]);
    expect(progress).toMatchObject({ total: 1, done: 1, late: 0, percent: 100 });
    expect((await notificationsOf(lea)).some((n) => n.kind === "tache_etat" && n.title.includes("terminée"))).toBe(true);
  });

  it("une personne étrangère à la tâche ne peut ni la lire ni la modifier, même par son identifiant", async () => {
    for (const intruder of [georges, sarah, omar]) {
      await expectAppError(asActor(intruder, (db) => setTaskStatus(db, intruder, taskId, "en_cours")), "introuvable");
      await expectAppError(asActor(intruder, (db) => addTaskComment(db, intruder, taskId, "Je passe par là.")), "introuvable");
      await expectAppError(asActor(intruder, (db) => deleteTask(db, intruder, taskId)), "introuvable");
      await expectAppError(asActor(intruder, (db) => listProjectTasks(db, intruder, projectId)), "introuvable");
      expect((await asActor(intruder, (db) => listMyTasks(db, intruder))).map((t) => t.id)).not.toContain(taskId);
    }
    // Le responsable agit sur l'état, pas sur le contenu de la tâche.
    await expectAppError(asActor(lea, (db) => updateTask(db, lea, taskId, { title: "Titre détourné" })), "non_autorise");
    await expectAppError(asActor(lea, (db) => deleteTask(db, lea, taskId)), "non_autorise");
  });

  it("signale une seule fois une tâche en retard, et de nouveau si l'échéance change", async () => {
    const late = await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Confirmer le bus", assigneeId: lea.memberId, dueDate: "2027-05-10" }));
    const system = <T,>(fn: Parameters<typeof withDb<T>>[1]) => withDb({ schoolId: world.a.schoolId }, fn);
    const count = async () => (await notificationsOf(lea)).filter((n) => n.kind === "tache_retard" && n.href.endsWith(late)).length;

    // Le jour de l'échéance, la tâche n'est pas encore en retard.
    await system((db) => notifyOverdueTasks(db, world.a.schoolId, "2027-05-10"));
    expect(await count()).toBe(0);
    await system((db) => notifyOverdueTasks(db, world.a.schoolId, "2027-05-11"));
    expect(await count()).toBe(1);
    // Les jours suivants, plus rien n'est à signaler dans l'établissement.
    expect(await system((db) => notifyOverdueTasks(db, world.a.schoolId, "2027-05-12"))).toBe(0);
    expect(await count()).toBe(1);
    expect((await notificationsOf(karim)).some((n) => n.kind === "tache_retard" && n.href.includes(`/fiches/${projectId}/taches`))).toBe(true);

    await asActor(karim, (db) => updateTask(db, karim, late, { title: "Confirmer le bus", assigneeId: lea.memberId, dueDate: "2027-05-12" }));
    expect(await system((db) => notifyOverdueTasks(db, world.a.schoolId, "2027-05-13"))).toBe(1);
    expect(await count()).toBe(2);
    await asActor(lea, (db) => setTaskStatus(db, lea, late, "en_cours"));
    await asActor(lea, (db) => setTaskStatus(db, lea, late, "terminee"));
    expect(await system((db) => notifyOverdueTasks(db, world.a.schoolId, "2027-06-01"))).toBe(0);
  });
});

describe("Périodes sensibles ou bloquées", () => {
  let blockedId: string;

  beforeAll(async () => {
    blockedId = await asActor(nadine, (db) =>
      savePeriod(db, nadine, {
        label: "Examens blancs de terminale",
        kind: "bloquee",
        startDate: "2027-02-08",
        endDate: "2027-02-12",
        reason: "Épreuves en cours.",
        levelIds: [world.a.levels["Terminale"]],
      }),
    );
    await asActor(nadine, (db) =>
      savePeriod(db, nadine, { label: "Conseils de classe", kind: "sensible", startDate: "2027-03-15", endDate: "2027-03-19", reason: "Enseignants très sollicités." }),
    );
  });

  it("une semaine d'examens de terminale ne bloque pas une intervention en sixième", async () => {
    const id = await draftFiche(karim, intervention("6e A", "2027-02-10"));
    expect((await asActor(karim, (db) => getDossier(db, karim, id))).periods).toHaveLength(0);
    await submitAs(karim, id);
    expect((await asActor(karim, (db) => loadProject(db, karim, id))).core.status).toBe("deposee");
  });

  it("bloque le dépôt d'une action de terminale, sauf dérogation nominative tracée", async () => {
    const id = await draftFiche(karim, intervention("Tle A", "2027-02-10"));
    const dossier = await asActor(karim, (db) => getDossier(db, karim, id));
    expect(dossier.periods).toHaveLength(1);
    expect(dossier.periods[0]).toMatchObject({ effect: "blocage", blocking: true, exception: null });
    await expectAppError(asActor(karim, (db) => submitProject(db, karim, id)), "conflit");
    expect((await asActor(karim, (db) => loadProject(db, karim, id))).core.status).toBe("brouillon");

    // Seul l'administrateur local accorde une dérogation, et elle est motivée.
    await expectAppError(asActor(karim, (db) => grantException(db, karim, { periodId: blockedId, memberId: karim.memberId, reason: "Je me l'accorde" })), "non_autorise");
    await expectAppError(asActor(nadine, (db) => grantException(db, nadine, { periodId: blockedId, memberId: karim.memberId, reason: "" })), "invalide");
    // Une dérogation accordée à quelqu'un d'autre ne vaut pas pour Karim.
    await asActor(nadine, (db) => grantException(db, nadine, { periodId: blockedId, memberId: lea.memberId, reason: "Oral de rattrapage" }));
    await expectAppError(asActor(karim, (db) => submitProject(db, karim, id)), "conflit");

    await asActor(nadine, (db) => grantException(db, nadine, { periodId: blockedId, memberId: karim.memberId, reason: "Intervenante disponible ce seul jour" }));
    const allowed = await asActor(karim, (db) => getDossier(db, karim, id));
    expect(allowed.periods[0].blocking).toBe(false);
    expect(allowed.periods[0].exception?.reason).toBe("Intervenante disponible ce seul jour");
    await submitAs(karim, id);
    const { events } = await asActor(karim, (db) => getDossier(db, karim, id));
    const trace = events.find((e) => e.kind === "derogation");
    expect(trace?.message).toContain("Examens blancs de terminale");
    expect(trace?.message).toContain("Intervenante disponible ce seul jour");
    const audit = await withDb({ schoolId: world.a.schoolId }, (db) =>
      db.query<{ action: string }>("select action from audit_log where school_id = $1 and target_type = 'calendar_period' and target_id = $2", [world.a.schoolId, blockedId]),
    );
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["periode_creee", "derogation_accordee"]));
  });

  it("une période sensible alerte sans empêcher le dépôt", async () => {
    const id = await draftFiche(karim, intervention("6e B", "2027-03-16"));
    const dossier = await asActor(karim, (db) => getDossier(db, karim, id));
    expect(dossier.periods).toHaveLength(1);
    expect(dossier.periods[0]).toMatchObject({ effect: "alerte", blocking: false });
    await submitAs(karim, id);
  });

  it("le paramétrage est réservé à l'administrateur local et invisible de l'école B", async () => {
    await expectAppError(
      asActor(karim, (db) => savePeriod(db, karim, { label: "Période pirate", kind: "bloquee", startDate: "2027-01-01", endDate: "2027-12-31", reason: "Non" })),
      "non_autorise",
    );
    await expectAppError(asActor(rima, (db) => deletePeriod(db, rima, blockedId)), "non_autorise");
    expect(await asActor(omar, (db) => listPeriods(db, omar))).toHaveLength(0);
    // L'administrateur de l'école B ne peut ni modifier ni supprimer une période de l'école A.
    await expectAppError(
      asActor(omar, (db) => savePeriod(db, omar, { id: blockedId, label: "Détournée", kind: "sensible", startDate: "2027-02-08", endDate: "2027-02-12", reason: "Non" })),
      "introuvable",
    );
    await asActor(omar, (db) => deletePeriod(db, omar, blockedId));
    expect((await asActor(nadine, (db) => listPeriods(db, nadine))).map((p) => p.id)).toContain(blockedId);
    // Une action de l'école B aux mêmes dates n'est pas concernée.
    const idB = await draftFiche(sarah, { title: "Sortie B", actionType: "sortie", startDate: "2027-02-10", classIds: [world.b.classes["4e B"]] });
    expect((await asActor(sarah, (db) => getDossier(db, sarah, idB))).periods).toHaveLength(0);
  });
});

describe("Pièces jointes et exports", () => {
  let projectId: string;
  let pieceId: string;

  beforeAll(async () => {
    projectId = await draftFiche(karim, museumVisit(world, { title: "Musée — pièces", startDate: "2027-06-08" }));
  });

  it("contrôle le format réel du fichier, sa taille et les doublons", async () => {
    await expectAppError(asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "devis.pdf", data: Buffer.from("MZ exécutable déguisé") })), "invalide");
    await expectAppError(asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "script.exe", data: PDF })), "invalide");
    await expectAppError(asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "vide.pdf", data: Buffer.alloc(0) })), "invalide");
    await expectAppError(
      asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "lourd.pdf", data: Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024)]) })),
      "invalide",
    );
    pieceId = await asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "../../etc/Devis du bus.pdf", data: PDF, label: "Devis du transporteur" }));
    await expectAppError(asActor(karim, (db) => addAttachment(db, karim, projectId, { filename: "copie.pdf", data: PDF })), "invalide");
    const pieces = await asActor(karim, (db) => listAttachments(db, karim, projectId));
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({ filename: "Devis du bus.pdf", label: "Devis du transporteur", mime: "application/pdf", sizeBytes: PDF.length });
  });

  it("une pièce n'est lisible que par les personnes autorisées sur le dossier, y compris par lien direct", async () => {
    const piece = await asActor(karim, (db) => getAttachment(db, karim, projectId, pieceId));
    expect(piece.data.equals(PDF)).toBe(true);
    // Brouillon : ni la direction, ni un collègue, ni l'école B.
    for (const intruder of [lea, rima, hala, sarah, omar]) {
      await expectAppError(asActor(intruder, (db) => getAttachment(db, intruder, projectId, pieceId)), "introuvable");
      await expectAppError(asActor(intruder, (db) => listAttachments(db, intruder, projectId)), "introuvable");
      await expectAppError(asActor(intruder, (db) => addAttachment(db, intruder, projectId, { filename: "intrus.pdf", data: Buffer.concat([PDF, Buffer.from("x")]) })), "introuvable");
      await expectAppError(asActor(intruder, (db) => deleteAttachment(db, intruder, projectId, pieceId)), "introuvable");
    }
    // Une pièce ne se lit pas à travers un autre dossier auquel on a accès.
    const other = await draftFiche(lea, { title: "Autre dossier" });
    await expectAppError(asActor(lea, (db) => getAttachment(db, lea, other, pieceId)), "introuvable");
  });

  it("une fois la fiche déposée, les pièces sont figées dans la version et ne se retirent plus", async () => {
    await submitAs(karim, projectId);
    const { snapshot } = await asActor(karim, (db) => getVersionSnapshot(db, karim, projectId, 1));
    expect(snapshot.pieces?.map((p) => p.filename)).toEqual(["Devis du bus.pdf"]);
    await expectAppError(asActor(karim, (db) => deleteAttachment(db, karim, projectId, pieceId)), "non_autorise");
    // La direction du cycle, qui examine le dossier, peut désormais lire la pièce mais pas en ajouter.
    expect((await asActor(rima, (db) => getAttachment(db, rima, projectId, pieceId))).filename).toBe("Devis du bus.pdf");
    await expectAppError(asActor(rima, (db) => addAttachment(db, rima, projectId, { filename: "avis.txt", data: Buffer.from("avis") })), "non_autorise");
    await expectAppError(asActor(sarah, (db) => getAttachment(db, sarah, projectId, pieceId)), "introuvable");
  });

  it("exporte la fiche en Word et en PDF, avec la mention de travail tant qu'elle n'est pas validée", async () => {
    const prepared = await asActor(karim, (db) => prepareFicheExport(db, karim, projectId));
    expect(prepared.doc.school.name).toContain("Lycée des Cèdres");
    expect(prepared.doc.draftNotice).toContain("DOCUMENT DE TRAVAIL");
    const text = JSON.stringify(prepared.doc.blocks);
    expect(text).toContain("Musée des sciences");
    expect(text).toContain("Devis du transporteur");
    expect(text).toContain("Visa de la direction du cycle");
    // Présentation du formulaire papier de l'établissement.
    expect(prepared.doc.title).toBe("Fiche action");
    expect(text).toContain("Objectifs visés du PE *");
    expect(text).toContain("Partie réservée au service financier");
    expect(text).toContain("Si refus, raison(s) de la décision");
    // Les remarques du service financier ne figurent pas dans l'export de l'organisateur.
    await asActor(georges, (db) => saveFinance(db, georges, projectId, { lines: [], notes: "REMARQUE-RESERVEE-FINANCE" }));
    expect(JSON.stringify((await asActor(karim, (db) => prepareFicheExport(db, karim, projectId))).doc.blocks)).not.toContain("REMARQUE-RESERVEE-FINANCE");
    expect(JSON.stringify((await asActor(georges, (db) => prepareFicheExport(db, georges, projectId))).doc.blocks)).toContain("REMARQUE-RESERVEE-FINANCE");
    const docx = await renderExport(prepared, "docx");
    expect(docx.data.subarray(0, 2).toString("latin1")).toBe("PK");
    expect(docx.fileName).toMatch(/^Fiche-action-Musee-pieces\.docx$/);
    const pdf = await renderExport(prepared, "pdf");
    expect(pdf.data.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.mime).toBe("application/pdf");

    for (const intruder of [lea, sarah, omar]) {
      await expectAppError(asActor(intruder, (db) => prepareFicheExport(db, intruder, projectId)), "introuvable");
    }
  });

  it("ajoute un second logo à droite de l'en-tête, propre à l'établissement et réservé à son administrateur", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    // Seul l'administrateur local règle l'en-tête ; le type réel du fichier est contrôlé, pas le type annoncé.
    await expectAppError(asActor(karim, (db) => setLogo(db, karim, { data: png, mime: "image/png" }, "partenaire")), "non_autorise");
    await expectAppError(asActor(nadine, (db) => setLogo(db, nadine, { data: Buffer.from("<svg onload=alert(1)>"), mime: "image/png" }, "partenaire")), "invalide");
    await asActor(nadine, (db) => setLogo(db, nadine, { data: png, mime: "application/octet-stream" }, "partenaire"));

    expect((await asActor(karim, (db) => getLogo(db, karim, "partenaire")))?.mime).toBe("image/png");
    // Le logo principal n'est pas touché, et l'école B ne voit rien.
    expect(await asActor(karim, (db) => getLogo(db, karim))).toBeNull();
    expect(await asActor(omar, (db) => getLogo(db, omar, "partenaire"))).toBeNull();

    const prepared = await asActor(karim, (db) => prepareFicheExport(db, karim, projectId));
    expect(prepared.logo).toBeNull();
    expect(prepared.partnerLogo).toMatchObject({ type: "png", width: 1, height: 1 });
    expect((await renderExport(prepared, "docx")).data.subarray(0, 2).toString("latin1")).toBe("PK");
    expect((await renderExport(prepared, "pdf")).data.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    await asActor(nadine, (db) => setLogo(db, nadine, null, "partenaire"));
    expect((await asActor(karim, (db) => prepareFicheExport(db, karim, projectId))).partnerLogo).toBeNull();
  });

  it("exporte un document destiné aux familles sans note interne, visa ni détail du budget", async () => {
    const proposal = await asActor(karim, (db) => prepareDocument(db, karim, projectId, "circulaire", null));
    const docId = await asActor(karim, (db) => saveDocument(db, karim, { projectId, kind: "circulaire", title: proposal.title, content: proposal.content, origin: proposal.origin }));
    const prepared = await asActor(karim, (db) => prepareDocumentExport(db, karim, projectId, docId));
    expect(prepared.doc.draftNotice).toContain("PROJET");
    const text = JSON.stringify(prepared.doc);
    expect(text).toContain("10 USD par élève");
    expect(text).not.toContain("NOTE-INTERNE");
    expect(text).not.toContain("Transport en bus");
    expect(text).not.toContain("Visa");
    expect((await renderExport(prepared, "docx")).data.length).toBeGreaterThan(2000);
    expect((await renderExport(prepared, "pdf")).data.length).toBeGreaterThan(1000);
    for (const intruder of [lea, sarah]) {
      await expectAppError(asActor(intruder, (db) => prepareDocumentExport(db, intruder, projectId, docId)), "introuvable");
    }
    // Le document d'un autre dossier ne s'exporte pas par celui-ci.
    const other = await draftFiche(lea, { title: "Autre dossier pour l'export" });
    await expectAppError(asActor(lea, (db) => prepareDocumentExport(db, lea, other, docId)), "introuvable");
  });
});

describe("Vie scolaire — cours perturbés", () => {
  let projectId: string;
  const P1 = "6b7c1d2e-0000-4000-8000-000000000001";
  const P2 = "6b7c1d2e-0000-4000-8000-000000000002";

  beforeAll(async () => {
    projectId = await draftFiche(lea, intervention("6e A", "2027-03-04", {
      title: "Atelier théâtre-forum",
      perturbations: [
        { id: P1, date: "2027-03-04", startTime: "10:00", endTime: "11:00", classId: world.a.classes["6e A"], teacherId: karim.memberId, teacherName: "", subject: "SVT", needsReplacement: false, note: "" },
        { id: P2, date: "2027-03-04", startTime: "10:00", endTime: "11:00", classId: world.a.classes["5e A"], teacherId: lea.memberId, teacherName: "", subject: "Histoire", needsReplacement: true, note: "" },
      ],
    }));
  });

  it("prévient le CPE à la validation et lui présente enseignants, créneaux, classes et besoins", async () => {
    await submitAs(lea, projectId);
    expect((await notificationsOf(sami)).filter((n) => n.kind === "vie_scolaire")).toHaveLength(0);
    // Avant validation, l'action apparaît comme prévisionnelle.
    let [project] = (await asActor(sami, (db) => listDisruptions(db, sami, { from: "2027-01-01" }))).filter((p) => p.projectId === projectId);
    expect(project.confirmed).toBe(false);

    await decideAs(rima, projectId, "valider", "Accord.");
    const received = (await notificationsOf(sami)).filter((n) => n.kind === "vie_scolaire");
    expect(received).toHaveLength(1);
    expect(received[0].href).toBe("/vie-scolaire");
    expect(received[0].body).toContain("aucun remplacement n'est prévu");

    [project] = (await asActor(sami, (db) => listDisruptions(db, sami, { from: "2027-01-01" }))).filter((p) => p.projectId === projectId);
    expect(project.confirmed).toBe(true);
    expect(project.pending).toBe(2);
    expect(project.lines.map((l) => `${l.className}|${l.teacher}|${l.subject}|${l.needsReplacement}`)).toEqual(["6e A|Karim Haddad|SVT|false", "5e A|Léa Martin|Histoire|true"]);
    expect(project.lines[0].when).toContain("jeudi 4 mars 2027, de 10 h à 11 h");
    // Aucun remplacement n'est annoncé sans intervention humaine.
    expect(project.lines.every((l) => l.handling === null)).toBe(true);
    expect(await asActor(sami, (db) => countPendingDisruptions(db, sami))).toBeGreaterThanOrEqual(2);
  });

  it("seule la vie scolaire indique un remplacement, avec une précision obligatoire", async () => {
    await expectAppError(asActor(karim, (db) => listDisruptions(db, karim)), "non_autorise");
    for (const other of [lea, rima, hala, nadine]) {
      await expectAppError(asActor(other, (db) => handleDisruption(db, other, { projectId, disruptionId: P2, status: "remplacement_prevu", note: "Par moi" })), "non_autorise");
    }
    await expectAppError(asActor(sami, (db) => handleDisruption(db, sami, { projectId, disruptionId: P2, status: "remplacement_prevu" })), "invalide");
    await expectAppError(asActor(sami, (db) => handleDisruption(db, sami, { projectId, disruptionId: P2, status: "confirme" })), "invalide");
    await asActor(sami, (db) => handleDisruption(db, sami, { projectId, disruptionId: P2, status: "remplacement_prevu", note: "M. Haddad prend la 5e A en salle 12" }));
    await asActor(sami, (db) => handleDisruption(db, sami, { projectId, disruptionId: P1, status: "pris_en_compte" }));

    const [project] = (await asActor(hala, (db) => listDisruptions(db, hala, { from: "2027-01-01" }))).filter((p) => p.projectId === projectId);
    expect(project.pending).toBe(0);
    expect(project.lines[1].handling).toMatchObject({ status: "remplacement_prevu", note: "M. Haddad prend la 5e A en salle 12", byName: "Sami Rahme" });
    expect((await notificationsOf(lea)).some((n) => n.kind === "vie_scolaire" && n.body?.includes("salle 12"))).toBe(true);

    await asActor(sami, (db) => handleDisruption(db, sami, { projectId, disruptionId: P1, status: "a_traiter" }));
    const [again] = (await asActor(sami, (db) => listDisruptions(db, sami, { from: "2027-01-01" }))).filter((p) => p.projectId === projectId);
    expect(again.pending).toBe(1);
  });

  it("l'école B ne voit ni ne traite les cours perturbés de l'école A ; l'annulation prévient le CPE", async () => {
    expect((await asActor(omar, (db) => listDisruptions(db, omar, { from: "2027-01-01" }))).map((p) => p.projectId)).not.toContain(projectId);
    await withDb({ system: true }, (db) => db.query("update memberships set roles = roles || '{vie_scolaire}' where id = $1", [omar.memberId]));
    const cpeB = await person(world, "b-admin");
    await expectAppError(asActor(cpeB, (db) => handleDisruption(db, cpeB, { projectId, disruptionId: P1, status: "pris_en_compte" })), "introuvable");

    await asActor(lea, (db) => cancelProject(db, lea, projectId, "La compagnie a annulé sa venue."));
    expect((await notificationsOf(sami)).some((n) => n.kind === "vie_scolaire" && n.title.startsWith("Action annulée"))).toBe(true);
    expect((await asActor(sami, (db) => listDisruptions(db, sami, { from: "2027-01-01" }))).map((p) => p.projectId)).not.toContain(projectId);
  });
});

describe("Notifications par e-mail", () => {
  const sent: EmailMessage[] = [];
  const transport: EmailTransport = {
    name: "test",
    async send(message) {
      sent.push(message);
    },
  };
  const statusOf = (recipient: Actor, kind: string) =>
    withDb({ schoolId: world.a.schoolId }, (db) =>
      db.query<{ email_status: string; email_attempts: number }>(
        "select email_status, email_attempts from notifications where school_id = $1 and recipient_id = $2 and kind = $3 order by created_at",
        [world.a.schoolId, recipient.memberId, kind],
      ),
    );
  let projectId: string;

  it("aucun service d'envoi n'est actif pendant les tests", () => {
    expect(configuredTransport()).toBeNull();
  });

  it("n'envoie rien tant que l'établissement n'a pas activé l'e-mail", async () => {
    projectId = await draftFiche(karim, intervention("3e A", "2027-04-20", { title: "Intervention — e-mails" }));
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Tâche avant activation", assigneeId: lea.memberId }));
    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(0);
    await expectAppError(asActor(karim, (db) => setEmailEnabled(db, karim, true)), "non_autorise");
  });

  it("envoie chaque notification une seule fois, à la seule personne concernée, avec un lien vers le dossier sécurisé", async () => {
    await asActor(nadine, (db) => setEmailEnabled(db, nadine, true));
    // Georges ne souhaite pas d'e-mail : sa préférence est respectée.
    await asActor(georges, (db) => setMyEmailPreference(db, georges, false));
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Relire le support", assigneeId: lea.memberId, dueDate: "2027-04-15" }));
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Vérifier la facture", assigneeId: georges.memberId }));

    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 1, failed: 0 });
    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    const message = sent[0];
    expect(message.to).toBe(world.profiles["a-enseignante2"].email);
    expect(message.subject).toContain("Relire le support");
    expect(message.text).toMatch(/http:\/\/localhost:3000\/taches#tache-[0-9a-f-]{36}/);
    expect(message.text).toContain("connexion Microsoft 365 requise");
    // Le message ne reprend ni la fiche ni ses notes internes.
    expect(`${message.text}${message.html}`).not.toContain("NOTE-INTERNE");
    expect((await statusOf(georges, "tache_affectee")).map((n) => n.email_status)).toEqual(["non_envoye"]);
    expect((await statusOf(lea, "tache_affectee")).map((n) => n.email_status)).toEqual(expect.arrayContaining(["envoye"]));
  });

  it("affiche les échecs d'envoi à l'administrateur, qui peut les reprendre", async () => {
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Tâche dont l'envoi échoue", assigneeId: rima.memberId }));
    const broken: EmailTransport = {
      name: "en panne",
      async send() {
        throw new Error("connexion refusée par le serveur de messagerie");
      },
    };
    for (let i = 0; i < 3; i++) expect(await sendPendingEmails(world.a.schoolId, broken)).toEqual({ sent: 0, failed: 1 });
    expect(await sendPendingEmails(world.a.schoolId, broken)).toEqual({ sent: 0, failed: 0 });
    expect(await statusOf(rima, "tache_affectee")).toEqual([{ email_status: "echec", email_attempts: 3 }]);

    await expectAppError(asActor(karim, (db) => getEmailActivity(db, karim)), "non_autorise");
    const activity = await asActor(nadine, (db) => getEmailActivity(db, nadine));
    expect(activity.enabled).toBe(true);
    expect(activity.failures).toHaveLength(1);
    expect(activity.failures[0]).toMatchObject({ recipientName: "Rima Saad", attempts: 3, error: "connexion refusée par le serveur de messagerie" });
    // La notification reste lisible dans l'application.
    expect((await notificationsOf(rima)).some((n) => n.title.includes("Tâche dont l'envoi échoue"))).toBe(true);

    expect(await asActor(nadine, (db) => retryFailedEmails(db, nadine))).toBe(1);
    const before = sent.length;
    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 1, failed: 0 });
    expect(sent.slice(before).map((m) => m.to)).toEqual([world.profiles["a-direction"].email]);
    expect((await asActor(nadine, (db) => getEmailActivity(db, nadine))).failures).toHaveLength(0);
  });

  it("le contrôle quotidien ne s'exécute qu'une fois par jour et l'école B reste à part", async () => {
    const idB = await draftFiche(sarah, { title: "Projet B" });
    await asActor(sarah, (db) => createTask(db, sarah, idB, { title: "Tâche de l'école B", assigneeId: omar.memberId }));
    const before = sent.length;
    // L'école B n'a pas activé l'e-mail ; un envoi pour l'école A ne touche jamais ses notifications.
    expect(await sendPendingEmails(world.b.schoolId, transport)).toEqual({ sent: 0, failed: 0 });
    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(before);
    await expectAppError(asActor(omar, (db) => getEmailActivity(db, karim)), "non_autorise");

    expect(await runDailyJobs(world.a.schoolId, "Asia/Beirut")).toBe(true);
    expect(await runDailyJobs(world.a.schoolId, "Asia/Beirut")).toBe(false);
    await withDb({ schoolId: world.a.schoolId }, (db) => db.query("update schools set daily_run_on = null where id = $1", [world.a.schoolId]));
    // Autre processus le même jour : la base fait foi.
    const claimed = await withDb({ schoolId: world.a.schoolId }, (db) =>
      db.query("update schools set daily_run_on = current_date + 1 where id = $1 and (daily_run_on is null or daily_run_on < current_date + 1) returning id", [world.a.schoolId]),
    );
    expect(claimed).toHaveLength(1);

    await asActor(nadine, (db) => setEmailEnabled(db, nadine, false));
    await asActor(karim, (db) => createTask(db, karim, projectId, { title: "Tâche après désactivation", assigneeId: lea.memberId }));
    expect(await sendPendingEmails(world.a.schoolId, transport)).toEqual({ sent: 0, failed: 0 });
  });
});

describe("Isolation des données du deuxième lot", () => {
  it("la base refuse à l'école B toute lecture ou écriture sur les tables de l'école A (politiques RLS)", async () => {
    const ctx = { userId: sarah.userId, schoolId: sarah.schoolId };
    const tables = ["tasks", "task_comments", "task_templates", "attachments", "calendar_periods", "calendar_period_exceptions", "disruption_handlings"];
    for (const table of tables) {
      const own = await withDb({ schoolId: world.a.schoolId }, (db) => db.query(`select 1 from ${table} where school_id = $1`, [world.a.schoolId]));
      expect(own.length, `${table} doit contenir des données de l'école A`).toBeGreaterThan(0);
      const rows = await withDb(ctx, (db) => db.query(`select 1 from ${table} where school_id = $1`, [world.a.schoolId]));
      expect(rows, table).toHaveLength(0);
      const all = await withDb({ userId: sarah.userId }, (db) => db.query(`select 1 from ${table}`));
      expect(all, `${table} sans établissement actif`).toHaveLength(0);
    }
    const updated = await withDb(ctx, (db) => db.query("update tasks set title = 'piraté' where school_id = $1 returning id", [world.a.schoolId]));
    expect(updated).toHaveLength(0);
    await expect(
      withDb(ctx, (db) =>
        db.query("insert into calendar_periods (school_id, label, kind, start_date, end_date, reason, created_by) values ($1, 'intrus', 'bloquee', '2027-01-01', '2027-12-31', 'x', $2)", [
          world.a.schoolId,
          sarah.memberId,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    // Les commentaires de tâche sont en ajout seul, même pour l'établissement propriétaire.
    await expect(withDb({ schoolId: world.a.schoolId }, (db) => db.query("update task_comments set body = 'réécrit'"))).rejects.toThrow(/permission denied/);
  });
});
