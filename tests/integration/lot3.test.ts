// Troisième lot : bilan, médiathèque privée, communication, statistiques,
// archives et duplication — sur une vraie base PostgreSQL, sans appel externe.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asActor, type Actor } from "@/server/actor";
import { closePool, withDb } from "@/server/db";
import { actorOf, decideAs, demoPng, draftFiche, submitAs, validateFully } from "@/server/demo/builder";
import { addLot3Demo } from "@/server/demo/seed";
import { archiveYear, listYearArchives, unarchiveYear } from "@/server/services/archives";
import { addAttachment, deleteAttachment, listAttachments } from "@/server/services/attachments";
import {
  countPendingRequests,
  createRequest,
  getEditorialRequest,
  handleRequest,
  listEditorial,
  listProjectRequests,
  notifyOverdueRequests,
  updateRequest,
  withdrawRequest,
  type HandlingInput,
} from "@/server/services/communication";
import { prepareAnnualReportExport, renderExport } from "@/server/services/exports";
import { addMedia, deleteMedia, getMediaFile, listLibrary, listProjectMedia, setMediaRights } from "@/server/services/media";
import { updateMember } from "@/server/services/members";
import { listNotifications } from "@/server/services/notifications";
import { duplicateProject, listProjects, loadProject } from "@/server/services/projects";
import { getReview, saveReview, type ReviewInput } from "@/server/services/reviews";
import { getAnnualReport, getStatistics, parseProjectFilters, searchArchives, statisticsCsv, type ProjectFilters } from "@/server/services/stats";
import { createTask, listProjectTasks, setTaskStatus } from "@/server/services/tasks";
import { cancelProject, getDossier, markRealized } from "@/server/services/workflow";
import type { FicheData } from "@/domain/fiche";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let karim: Actor;
let lea: Actor;
let rima: Actor;
let hala: Actor;
let georges: Actor;
let nadine: Actor;
let jad: Actor;
let sarah: Actor;
let omar: Actor;
/** Membre de l'école B à qui l'on confie aussi le rôle « communication ». */
let yara: Actor;

/** L'action réalisée du jeu de démonstration : Karim l'organise, Léa la coorganise. */
let littoral: string;
let requestId: string;
let publicMediaId: string;
let privateMediaId: string;

const TODAY = "2026-12-17";
const filters = (overrides: Partial<ProjectFilters> = {}): ProjectFilters => ({ ...parseProjectFilters({}), ...overrides });
const review = (overrides: Partial<ReviewInput> = {}): ReviewInput => ({
  participants: null, indicatorLabel: "", indicatorTarget: "", indicatorResult: "", observations: "", improvements: "", ...overrides,
});
const handling = (overrides: Partial<HandlingInput> = {}): HandlingInput => ({
  status: "pret", finalText: "", commNote: "", publishedChannels: [], publicationRef: "", rightsChecked: false, ...overrides,
});
const notificationsOf = (actor: Actor) => asActor(actor, (db) => listNotifications(db, actor, 200));

/** Intervention gratuite : circuit court (un visa de la direction du cycle). */
function intervention(title: string, overrides: Partial<FicheData> = {}): Partial<FicheData> & { title: string } {
  return {
    title,
    actionType: "intervention",
    nature: "pedagogique",
    schoolYearId: world.a.yearId,
    objectifs: "Découvrir un métier scientifique.",
    classIds: [world.a.classes["2de A"]],
    headcount: 25,
    description: "Échange d'une heure avec une intervenante.",
    intervenants: "Une chercheuse invitée",
    roomId: world.a.items["salle:CDI"],
    startDate: "2027-04-06",
    startTime: "10:00",
    endTime: "11:00",
    budgetStatus: "gratuit",
    ...overrides,
  };
}

async function validatedIntervention(owner: Actor, title: string, overrides: Partial<FicheData> = {}): Promise<string> {
  const id = await draftFiche(owner, intervention(title, overrides));
  await submitAs(owner, id);
  await decideAs(rima, id, "valider", "Accord.");
  return id;
}

beforeAll(async () => {
  world = await createWorld();
  karim = await person(world, "a-enseignant");
  lea = await person(world, "a-enseignante2");
  rima = await person(world, "a-direction");
  hala = await person(world, "a-chef");
  georges = await person(world, "a-finance");
  nadine = await person(world, "a-admin");
  jad = await person(world, "a-communication");
  sarah = await person(world, "b-enseignante");
  omar = await person(world, "b-admin");
  const direction = await person(world, "b-direction");
  await asActor(omar, (db) => updateMember(db, omar, direction.memberId, { displayName: direction.displayName, roles: ["direction_cycle", "communication"], cycleIds: [] }));
  yara = await actorOf(world.profiles["b-direction"], world.b.schoolId);
  ({ littoral, requestId, publicMediaId, privateMediaId } = await addLot3Demo(world));
}, 180_000);

afterAll(async () => {
  await closePool();
});

describe("bilan après l'action", () => {
  let projectId: string;

  beforeAll(async () => {
    projectId = await validatedIntervention(karim, "Intervention pour le bilan", { coorganizerIds: [lea.memberId], formation: "suivie" });
  });

  it("ne s'ouvre qu'une fois la réalisation confirmée : une date passée ne suffit pas", async () => {
    const before = await asActor(karim, (db) => getReview(db, karim, projectId));
    expect(before).toMatchObject({ review: null, open: false, canEdit: false });
    await expectAppError(asActor(karim, (db) => saveReview(db, karim, projectId, review({ observations: "Trop tôt." }))), "non_autorise");
  });

  it("la clôture reste possible sans aucun bilan", async () => {
    await asActor(lea, (db) => markRealized(db, lea, projectId));
    const dossier = await asActor(karim, (db) => getDossier(db, karim, projectId));
    expect(dossier.project.core.status).toBe("realisee");
    const view = await asActor(karim, (db) => getReview(db, karim, projectId));
    expect(view).toMatchObject({ review: null, open: true, canEdit: true });
    const { projects } = await asActor(karim, (db) => getStatistics(db, karim, filters()));
    expect(projects.find((p) => p.id === projectId)).toMatchObject({ status: "realisee", review: null });
  });

  it("l'équipe renseigne un bilan court ; les autres lecteurs du dossier le lisent sans le modifier", async () => {
    await expectAppError(asActor(karim, (db) => saveReview(db, karim, projectId, review())), "invalide");
    await expectAppError(asActor(karim, (db) => saveReview(db, karim, projectId, review({ indicatorResult: "12" }))), "invalide");
    await expectAppError(asActor(karim, (db) => saveReview(db, karim, projectId, review({ participants: -3 }))), "invalide");
    await asActor(lea, (db) => saveReview(db, lea, projectId, review({ participants: 23, observations: "Échanges nourris.", improvements: "Prévoir un micro." })));
    await asActor(karim, (db) => saveReview(db, karim, projectId, review({ participants: 24, indicatorLabel: "Questions posées", indicatorResult: "18", observations: "Échanges nourris." })));

    const asDirection = await asActor(rima, (db) => getReview(db, rima, projectId));
    expect(asDirection.canEdit).toBe(false);
    expect(asDirection.review).toMatchObject({ participants: 24, indicatorLabel: "Questions posées", indicatorResult: "18", updatedByName: karim.displayName });
    await expectAppError(asActor(rima, (db) => saveReview(db, rima, projectId, review({ observations: "Avis de la direction." }))), "non_autorise");
    // Le service financier et la cheffe d'établissement lisent tout dossier déposé ; la communication, non.
    expect((await asActor(georges, (db) => getReview(db, georges, projectId))).canEdit).toBe(false);
    for (const intruder of [sarah, omar, jad]) {
      await expectAppError(asActor(intruder, (db) => getReview(db, intruder, projectId)), "introuvable");
      await expectAppError(asActor(intruder, (db) => saveReview(db, intruder, projectId, review({ observations: "Intrusion." }))), "introuvable");
    }
  });

  it("un compte rendu de formation se joint au bilan, après la réalisation", async () => {
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 0x20), Buffer.from("\n%%EOF")]);
    const id = await asActor(lea, (db) => addAttachment(db, lea, projectId, { filename: "compte-rendu-formation.pdf", data: pdf, label: "Stage de médiation scientifique", category: "compte_rendu_formation" }));
    const view = await asActor(rima, (db) => getReview(db, rima, projectId));
    expect(view.reports.map((r) => r.id)).toEqual([id]);
    // Il ne se mélange pas aux pièces du dossier, mais reste dans la même liste protégée.
    const all = await asActor(karim, (db) => listAttachments(db, karim, projectId));
    expect(all.find((a) => a.id === id)?.category).toBe("compte_rendu_formation");
    await expectAppError(asActor(rima, (db) => deleteAttachment(db, rima, projectId, id)), "non_autorise");
    await asActor(karim, (db) => deleteAttachment(db, karim, projectId, id));
    expect((await asActor(karim, (db) => getReview(db, karim, projectId))).reports).toEqual([]);
  });
});

describe("médiathèque privée", () => {
  it("les médias d'un projet ne sont visibles que de son équipe", async () => {
    for (const member of [karim, lea]) {
      const media = await asActor(member, (db) => listProjectMedia(db, member, littoral));
      expect(media.map((m) => m.id).sort()).toEqual([publicMediaId, privateMediaId].sort());
    }
    // La direction, la cheffe d'établissement et l'administratrice ouvrent le dossier, pas ses médias.
    for (const reader of [rima, hala, nadine, georges, sarah, omar, yara]) {
      await expectAppError(asActor(reader, (db) => listProjectMedia(db, reader, littoral)), "introuvable");
      for (const id of [publicMediaId, privateMediaId]) {
        await expectAppError(asActor(reader, (db) => getMediaFile(db, reader, id)), "introuvable");
      }
      expect(await asActor(reader, (db) => listLibrary(db, reader))).toEqual([]);
    }
  });

  it("le service communication ne reçoit que les médias autorisés et transmis dans une demande", async () => {
    const file = await asActor(jad, (db) => getMediaFile(db, jad, publicMediaId));
    expect(file).toMatchObject({ filename: "releve-des-dechets.png", mime: "image/png", isImage: true });
    await expectAppError(asActor(jad, (db) => getMediaFile(db, jad, privateMediaId)), "introuvable");

    // Autorisé mais transmis dans aucune demande : toujours invisible pour la communication.
    const loose = await asActor(lea, async (db) => {
      const id = await addMedia(db, lea, littoral, { filename: "affiche.png", data: demoPng([120, 40, 160]), kind: "support", caption: "Affiche de l'action" });
      await setMediaRights(db, lea, littoral, id, { channels: ["affichage"], basis: "sans_eleve", confirmed: true });
      return id;
    });
    await expectAppError(asActor(jad, (db) => getMediaFile(db, jad, loose)), "introuvable");

    const library = await asActor(jad, (db) => listLibrary(db, jad));
    expect(library.map((m) => m.id)).toEqual([publicMediaId]);
    expect(library[0]).toMatchObject({ team: false, rights: { authorized: true, channels: ["site", "lettre"] } });
    const mine = await asActor(karim, (db) => listLibrary(db, karim));
    expect(mine.map((m) => m.id).sort()).toEqual([publicMediaId, privateMediaId, loose].sort());
    expect((await asActor(karim, (db) => listLibrary(db, karim, { rights: "prive" }))).map((m) => m.id)).toEqual([privateMediaId]);
    expect((await asActor(karim, (db) => listLibrary(db, karim, { q: "RELEVÉ" }))).map((m) => m.id)).toEqual([publicMediaId]);
    await asActor(lea, (db) => deleteMedia(db, lea, littoral, loose));
  });

  it("les droits de diffusion se déclarent explicitement, média par média", async () => {
    await expectAppError(asActor(karim, (db) => setMediaRights(db, karim, littoral, privateMediaId, { channels: ["site"], basis: "sans_eleve", confirmed: false })), "invalide");
    await expectAppError(asActor(karim, (db) => setMediaRights(db, karim, littoral, privateMediaId, { channels: ["site"], basis: "", confirmed: true })), "invalide");
    await expectAppError(asActor(rima, (db) => setMediaRights(db, rima, littoral, privateMediaId, { channels: ["site"], basis: "sans_eleve", confirmed: true })), "introuvable");
    await expectAppError(asActor(jad, (db) => setMediaRights(db, jad, littoral, privateMediaId, { channels: ["site"], basis: "sans_eleve", confirmed: true })), "introuvable");
    const media = await asActor(karim, (db) => listProjectMedia(db, karim, littoral));
    expect(media.find((m) => m.id === privateMediaId)?.rights).toMatchObject({ authorized: false, channels: [], basis: null });
    expect(media.find((m) => m.id === publicMediaId)?.rights).toMatchObject({ authorized: true, basis: "sans_eleve", byName: karim.displayName });
  });

  it("retire les métadonnées d'une image et refuse un fichier déguisé", async () => {
    const withSecrets = demoPng([200, 30, 30], [
      { type: "tEXt", data: Buffer.from("Comment\0Lieu-Secret-33.89N", "latin1") },
      { type: "eXIf", data: Buffer.from("Appareil-Secret", "latin1") },
    ]);
    const id = await asActor(karim, (db) => addMedia(db, karim, littoral, { filename: "../../Photo de plage.PNG", data: withSecrets, kind: "photo" }));
    const stored = await asActor(karim, (db) => getMediaFile(db, karim, id));
    expect(stored.filename).not.toContain("/");
    expect(stored.data.toString("latin1")).not.toContain("Secret");
    expect(stored.data.equals(demoPng([200, 30, 30]))).toBe(true);
    // Le même fichier, même avec d'autres métadonnées, n'est pas enregistré deux fois.
    await expectAppError(asActor(lea, (db) => addMedia(db, lea, littoral, { filename: "copie.png", data: demoPng([200, 30, 30]), kind: "photo" })), "invalide");
    await expectAppError(asActor(karim, (db) => addMedia(db, karim, littoral, { filename: "script.png", data: Buffer.from("<script>alert(1)</script>"), kind: "photo" })), "invalide");
    await expectAppError(asActor(karim, (db) => addMedia(db, karim, littoral, { filename: "programme.exe", data: Buffer.from("MZ"), kind: "support" })), "invalide");
    await expectAppError(asActor(karim, (db) => addMedia(db, karim, littoral, { filename: "note.pdf", data: Buffer.from("%PDF-1.4 texte"), kind: "photo" })), "invalide");
    await expectAppError(asActor(sarah, (db) => addMedia(db, sarah, littoral, { filename: "intrus.png", data: demoPng([1, 1, 1]), kind: "photo" })), "introuvable");
    await asActor(karim, (db) => deleteMedia(db, karim, littoral, id));
  });
});

describe("demandes au service communication", () => {
  it("une demande n'est possible qu'après validation, et jamais avec un média privé", async () => {
    const draft = await draftFiche(karim, intervention("Intervention non déposée"));
    await expectAppError(asActor(karim, (db) => createRequest(db, karim, draft, { title: "Article", body: "Texte proposé pour le site.", channels: ["site"], dueDate: null, mediaIds: [] })), "non_autorise");
    expect((await asActor(karim, (db) => listProjectRequests(db, karim, draft, TODAY))).canRequest).toBe(false);

    const base = { title: "Photo de groupe", body: "Une photo de groupe pour la lettre aux familles.", channels: ["lettre"], dueDate: null };
    await expectAppError(asActor(karim, (db) => createRequest(db, karim, littoral, { ...base, mediaIds: [privateMediaId] })), "invalide");
    await expectAppError(asActor(karim, (db) => createRequest(db, karim, littoral, { ...base, channels: [] , mediaIds: [] })), "invalide");
    await expectAppError(asActor(rima, (db) => createRequest(db, rima, littoral, { ...base, mediaIds: [] })), "introuvable");
    await expectAppError(asActor(sarah, (db) => createRequest(db, sarah, littoral, { ...base, mediaIds: [] })), "introuvable");
  });

  it("le service communication voit son calendrier éditorial, pas le dossier", async () => {
    const editorial = await asActor(jad, (db) => listEditorial(db, jad, TODAY));
    const item = editorial.requests.find((r) => r.id === requestId)!;
    expect(item).toMatchObject({ status: "a_preparer", dueDate: "2027-01-15", late: false, channels: ["site", "lettre"], hiddenMedia: 0 });
    expect(item.media.map((m) => m.id)).toEqual([publicMediaId]);
    expect(item.project).toMatchObject({ title: "Nettoyage du littoral et tri des déchets", organizerName: karim.displayName });
    expect(await asActor(jad, (db) => countPendingRequests(db, jad))).toBe(1);
    // Le rôle « communication » n'ouvre ni le dossier, ni la liste des fiches.
    await expectAppError(asActor(jad, (db) => getDossier(db, jad, littoral)), "introuvable");
    expect((await asActor(jad, (db) => listProjects(db, jad, "toutes"))).map((p) => p.id)).not.toContain(littoral);
    // Les autres rôles n'ont pas de calendrier éditorial.
    for (const other of [karim, rima, hala, nadine]) {
      await expectAppError(asActor(other, (db) => listEditorial(db, other, TODAY)), "non_autorise");
      await expectAppError(asActor(other, (db) => getEditorialRequest(db, other, requestId, TODAY)), "introuvable");
      await expectAppError(asActor(other, (db) => handleRequest(db, other, requestId, handling())), "non_autorise");
    }
  });

  it("le service communication de l'école B ne voit ni les demandes ni les médias de l'école A", async () => {
    expect(await asActor(yara, (db) => listEditorial(db, yara, TODAY))).toEqual({ requests: [], needs: [] });
    expect(await asActor(yara, (db) => countPendingRequests(db, yara))).toBe(0);
    await expectAppError(asActor(yara, (db) => getEditorialRequest(db, yara, requestId, TODAY)), "introuvable");
    await expectAppError(asActor(yara, (db) => handleRequest(db, yara, requestId, handling({ status: "pret" }))), "introuvable");
    await expectAppError(asActor(yara, (db) => getMediaFile(db, yara, publicMediaId)), "introuvable");
    expect(await asActor(yara, (db) => listLibrary(db, yara))).toEqual([]);
    expect((await asActor(jad, (db) => getEditorialRequest(db, jad, requestId, TODAY))).status).toBe("a_preparer");
  });

  it("« À préparer », « Prêt », « Publié » : la publication exige le contrôle explicite des droits", async () => {
    const edit = { title: "Article : les 3e A ont nettoyé le littoral", body: "Jeudi 19 novembre 2026, les élèves de 3e A ont ramassé et trié 41 kg de déchets.", channels: ["site", "lettre"], dueDate: "2027-01-15", mediaIds: [publicMediaId] };
    await asActor(jad, (db) => handleRequest(db, jad, requestId, handling({ status: "pret", finalText: "Premier jet." })));
    // Une fois prise en charge, l'équipe ne modifie plus la demande.
    await expectAppError(asActor(karim, (db) => updateRequest(db, karim, littoral, requestId, edit)), "conflit");
    // Le service communication peut la renvoyer à l'équipe, en disant ce qui manque.
    await expectAppError(asActor(jad, (db) => handleRequest(db, jad, requestId, handling({ status: "a_preparer" }))), "invalide");
    await asActor(jad, (db) => handleRequest(db, jad, requestId, handling({ status: "a_preparer", commNote: "Il manque l'année dans la date de l'action." })));
    expect((await notificationsOf(karim)).some((n) => n.href.includes(littoral) && (n.body ?? "").includes("Il manque l'année"))).toBe(true);
    await asActor(karim, (db) => updateRequest(db, karim, littoral, requestId, edit));
    await expectAppError(asActor(lea, (db) => updateRequest(db, lea, littoral, requestId, { ...edit, mediaIds: [privateMediaId] })), "invalide");
    await asActor(jad, (db) => handleRequest(db, jad, requestId, handling({ status: "pret", finalText: "Les 3e A ont trié 41 kg de déchets." })));

    const publish = (overrides: Partial<HandlingInput>) => asActor(jad, (db) => handleRequest(db, jad, requestId, handling({ status: "publie", ...overrides })));
    await expectAppError(publish({ publishedChannels: [], rightsChecked: true }), "invalide");
    await expectAppError(publish({ publishedChannels: ["site"], rightsChecked: false }), "invalide");
    // Un canal que l'équipe n'a pas demandé.
    await expectAppError(publish({ publishedChannels: ["reseaux"], rightsChecked: true }), "invalide");
    expect((await asActor(jad, (db) => getEditorialRequest(db, jad, requestId, TODAY))).status).toBe("pret");

    await publish({ finalText: "Les 3e A ont trié 41 kg de déchets.", publishedChannels: ["site"], rightsChecked: true, publicationRef: "Site de l'établissement, rubrique Actualités" });
    const published = await asActor(karim, (db) => listProjectRequests(db, karim, littoral, TODAY));
    expect(published.requests.find((r) => r.id === requestId)).toMatchObject({
      status: "publie", publishedChannels: ["site"], publishedByName: jad.displayName, finalText: "Les 3e A ont trié 41 kg de déchets.",
    });
    await expectAppError(asActor(karim, (db) => withdrawRequest(db, karim, littoral, requestId)), "conflit");
    // L'organisateur et la coorganisatrice sont prévenus ; la décision figure dans l'historique du dossier.
    for (const member of [karim, lea]) {
      expect((await notificationsOf(member)).some((n) => n.href.includes(littoral) && /publi/i.test(`${n.title} ${n.body}`))).toBe(true);
    }
    const dossier = await asActor(karim, (db) => getDossier(db, karim, littoral));
    expect(dossier.events.some((e) => /publi/i.test(e.message ?? "") && e.actorName === jad.displayName)).toBe(true);
  });

  it("un support non autorisé pour un canal, ou redevenu privé, bloque la publication", async () => {
    const second = await asActor(lea, (db) =>
      createRequest(db, lea, littoral, { title: "Brève pour la presse locale", body: "Une brève sur l'action de nettoyage du littoral.", channels: ["site", "presse"], dueDate: "2026-12-01", mediaIds: [publicMediaId] }),
    );
    const item = await asActor(jad, (db) => getEditorialRequest(db, jad, second, TODAY));
    expect(item).toMatchObject({ status: "a_preparer", late: true });
    // Le relevé est autorisé pour le site et la lettre, pas pour la presse.
    await expectAppError(asActor(jad, (db) => handleRequest(db, jad, second, handling({ status: "publie", publishedChannels: ["site", "presse"], rightsChecked: true }))), "conflit");

    // L'équipe retire l'autorisation : le média redevient privé et disparaît pour la communication.
    await asActor(karim, (db) => setMediaRights(db, karim, littoral, publicMediaId, { channels: [], basis: "", confirmed: false }));
    await expectAppError(asActor(jad, (db) => getMediaFile(db, jad, publicMediaId)), "introuvable");
    const hidden = await asActor(jad, (db) => getEditorialRequest(db, jad, second, TODAY));
    expect(hidden.media).toEqual([]);
    expect(hidden.hiddenMedia).toBe(1);
    expect(await asActor(jad, (db) => listLibrary(db, jad))).toEqual([]);
    await expectAppError(asActor(jad, (db) => handleRequest(db, jad, second, handling({ status: "publie", publishedChannels: ["site"], rightsChecked: true }))), "conflit");
    // Le retrait après publication est signalé au service communication.
    expect((await notificationsOf(jad)).some((n) => /droits|diffusion/i.test(`${n.title} ${n.body}`))).toBe(true);

    // Droits déclarés à nouveau, pour le site seulement : la publication sur le site redevient possible.
    await asActor(karim, (db) => setMediaRights(db, karim, littoral, publicMediaId, { channels: ["site", "lettre"], basis: "sans_eleve", confirmed: true }));
    await asActor(jad, (db) => handleRequest(db, jad, second, handling({ status: "publie", publishedChannels: ["site"], rightsChecked: true })));
    expect((await asActor(jad, (db) => getEditorialRequest(db, jad, second, TODAY))).status).toBe("publie");
  });

  it("une échéance dépassée est rappelée une seule fois, dans l'établissement concerné", async () => {
    const third = await asActor(karim, (db) =>
      createRequest(db, karim, littoral, { title: "Affichage dans le hall", body: "Un panneau pour le hall d'entrée.", channels: ["affichage"], dueDate: "2026-12-10", mediaIds: [] }),
    );
    const system = <T>(fn: Parameters<typeof withDb<T>>[1]) => withDb({ system: true, schoolId: world.a.schoolId }, fn);
    const before = (await notificationsOf(jad)).length;
    expect(await system((db) => notifyOverdueRequests(db, world.a.schoolId, TODAY))).toBe(1);
    expect(await system((db) => notifyOverdueRequests(db, world.a.schoolId, TODAY))).toBe(0);
    expect((await notificationsOf(jad)).length).toBe(before + 1);
    expect(await withDb({ system: true, schoolId: world.b.schoolId }, (db) => notifyOverdueRequests(db, world.b.schoolId, TODAY))).toBe(0);
    await asActor(karim, (db) => withdrawRequest(db, karim, littoral, third));
    await expectAppError(asActor(jad, (db) => getEditorialRequest(db, jad, third, TODAY)), "introuvable");
  });

  it("une action annulée ne peut plus être publiée", async () => {
    const projectId = await validatedIntervention(lea, "Intervention finalement annulée");
    const id = await asActor(lea, (db) => createRequest(db, lea, projectId, { title: "Annonce", body: "Annonce de l'intervention à venir.", channels: ["site"], dueDate: null, mediaIds: [] }));
    await asActor(lea, (db) => cancelProject(db, lea, projectId, "Intervenante indisponible."));
    await expectAppError(asActor(jad, (db) => handleRequest(db, jad, id, handling({ status: "publie", publishedChannels: ["site"], rightsChecked: true }))), "conflit");
    expect((await asActor(jad, (db) => getEditorialRequest(db, jad, id, TODAY))).project.cancelled).toBe(true);
  });
});

describe("statistiques", () => {
  it("scénario 7 : l'action réalisée par deux coorganisateurs n'est comptée qu'une fois", async () => {
    const only = filters({ odd: 14 });
    for (const reader of [karim, lea, rima, hala]) {
      const { stats, projects } = await asActor(reader, (db) => getStatistics(db, reader, only));
      expect(projects.map((p) => p.id)).toEqual([littoral]);
      expect(stats).toMatchObject({ proposed: 1, validated: 1, realized: 1, pending: 0, headcountRealized: 27 });
      expect(stats.byTeacher.map((l) => l.label).sort()).toEqual([karim.displayName, lea.displayName].sort());
      expect(stats.byTeacher.every((l) => l.proposed === 1 && l.realized === 1)).toBe(true);
      expect(stats.costs).toEqual([
        {
          currency: "USD",
          proposed: { schoolCents: 15000, familiesCents: 13500, totalCents: 28500 },
          validated: { schoolCents: 15000, familiesCents: 13500, totalCents: 28500 },
          realized: { schoolCents: 15000, familiesCents: 13500, totalCents: 28500 },
        },
      ]);
      expect(stats.delay?.count).toBe(1);
      expect(stats.reviews).toEqual({ count: 1, participants: 25, withParticipants: 1, withIndicator: 1 });
    }
    // Avec le filtre « enseignant », l'action apparaît pour chacun des deux, toujours une seule fois.
    for (const teacher of [karim, lea]) {
      const { projects } = await asActor(hala, (db) => getStatistics(db, hala, filters({ teacherId: teacher.memberId, status: "realisee", classId: world.a.classes["3e A"] })));
      expect(projects.filter((p) => p.id === littoral)).toHaveLength(1);
    }
  });

  it("ne compte ni les brouillons, ni les fiches que la personne ne peut pas ouvrir", async () => {
    const draft = await draftFiche(karim, intervention("Brouillon jamais déposé"));
    const submitted = await draftFiche(karim, intervention("Intervention en attente de visa", { startDate: "2027-04-13" }));
    await submitAs(karim, submitted);
    const mine = await asActor(karim, (db) => getStatistics(db, karim, filters()));
    expect(mine.projects.map((p) => p.id)).not.toContain(draft);
    expect(mine.projects.find((p) => p.id === submitted)?.status).toBe("deposee");
    expect(mine.stats.proposed).toBe(mine.projects.length);
    expect(mine.stats.pending).toBeGreaterThanOrEqual(1);
    // Léa ne voit pas la fiche de Karim dont elle n'est pas coorganisatrice ; le service communication non plus.
    for (const other of [lea, jad]) {
      const { projects } = await asActor(other, (db) => getStatistics(db, other, filters()));
      expect(projects.map((p) => p.id)).not.toContain(submitted);
    }
    expect((await asActor(jad, (db) => getStatistics(db, jad, filters()))).stats.proposed).toBe(0);
  });

  it("applique les filtres demandés", async () => {
    const ids = async (f: Partial<ProjectFilters>) => (await asActor(hala, (db) => getStatistics(db, hala, filters(f)))).projects.map((p) => p.id);
    expect(await ids({ yearId: world.a.yearId })).toContain(littoral);
    expect(await ids({ yearId: world.b.yearId })).toEqual([]);
    expect(await ids({ from: "2026-11-01", to: "2026-11-30" })).toEqual([littoral]);
    expect(await ids({ from: "2026-11-20" })).not.toContain(littoral);
    expect(await ids({ to: "2026-11-18" })).not.toContain(littoral);
    expect(await ids({ actionType: "sortie", status: "realisee" })).toEqual([littoral]);
    expect(await ids({ actionType: "voyage" })).toEqual([]);
    expect(await ids({ cycleId: world.a.cycles["Collège"], levelId: world.a.levels["3e"] })).toEqual([littoral]);
    expect(await ids({ cycleId: world.a.cycles["Primaire"] })).toEqual([]);
    expect(await ids({ classId: world.a.classes["6e A"] })).not.toContain(littoral);
    expect(await ids({ disciplineId: world.a.items["discipline:Histoire-géographie"] })).toEqual([littoral]);
    expect(await ids({ disciplineId: world.a.items["discipline:Arts plastiques"] })).toEqual([]);
    expect(await ids({ axisId: world.a.items["axe:Citoyenneté et vivre-ensemble"] })).toEqual([littoral]);
    expect(await ids({ axisId: world.a.items["axe:Culture scientifique"] })).toEqual([]);
    expect(await ids({ odd: 12 })).toEqual([littoral]);
    expect(await ids({ odd: 3 })).toEqual([]);
    expect(await ids({ formation: "suivie" })).not.toContain(littoral);
    expect((await ids({ formation: "suivie" })).length).toBe(1);
    // Une valeur inattendue dans l'adresse est ignorée, jamais transmise à la base.
    expect(parseProjectFilters({ annee: "'; drop table projects; --", odd: "99", type: "inconnu", du: "hier" })).toEqual(parseProjectFilters({}));
  });

  it("isole les statistiques, l'export et le bilan annuel de chaque établissement", async () => {
    for (const outsider of [sarah, omar, yara]) {
      const all = await asActor(outsider, (db) => getStatistics(db, outsider, filters()));
      expect(all.projects.map((p) => p.id)).not.toContain(littoral);
      // Même en visant les identifiants de l'école A (enseignant, classe, année).
      for (const f of [{ teacherId: karim.memberId }, { classId: world.a.classes["3e A"] }, { yearId: world.a.yearId }, { odd: 14 }]) {
        const { stats, projects } = await asActor(outsider, (db) => getStatistics(db, outsider, filters(f)));
        expect(projects).toEqual([]);
        expect(stats.proposed).toBe(0);
      }
      const csv = await asActor(outsider, (db) => statisticsCsv(db, outsider, filters()));
      expect(csv).not.toContain("littoral");
      expect(csv).not.toContain(karim.displayName);
      expect(await asActor(outsider, (db) => getAnnualReport(db, outsider, world.a.yearId, TODAY))).toBeNull();
      expect(await asActor(outsider, (db) => prepareAnnualReportExport(db, outsider, world.a.yearId))).toBeNull();
    }
  });

  it("exporte le détail des fiches accessibles dans un CSV lisible par Excel", async () => {
    const csv = await asActor(lea, (db) => statisticsCsv(db, lea, filters({ odd: 14 })));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Coût total (USD)");
    const header = lines[0].replace("\uFEFF", "").split(";");
    const row = lines[1].split(";");
    const cell = (name: string) => row[header.indexOf(name)];
    expect(cell("Intitulé")).toBe("Nettoyage du littoral et tri des déchets");
    expect(cell("Organisateur")).toBe(karim.displayName);
    expect(cell("Coorganisateurs")).toBe(lea.displayName);
    expect(cell("Coût total (USD)")).toBe("285");
    expect(cell("Part de l'établissement (USD)")).toBe("150");
    expect(cell("Part des familles (USD)")).toBe("135");
    expect(cell("Réalisée")).toBe("Oui");
    expect(cell("Participants (bilan)")).toBe("25");
    // Les notes internes et le contenu du bilan ne figurent pas dans l'export.
    expect(csv).not.toContain("plastiques");
  });

  it("rédige le bilan annuel à partir des chiffres, exportable en Word et en PDF", async () => {
    const view = (await asActor(hala, (db) => getAnnualReport(db, hala, world.a.yearId, TODAY)))!;
    const { stats } = await asActor(hala, (db) => getStatistics(db, hala, filters({ yearId: world.a.yearId })));
    expect(view.stats).toEqual(stats);
    const text = view.report.sections.flatMap((s) => s.paragraphs).join("\n");
    expect(text).toContain(`${stats.proposed} actions ont été proposées`);
    expect(text).toContain(`dont ${stats.realized} réalisée`);
    expect(view.report.note).toContain(hala.displayName);
    expect(await asActor(hala, (db) => getAnnualReport(db, hala, "pas-un-identifiant", TODAY))).toBeNull();
    for (const format of ["docx", "pdf"] as const) {
      const prepared = (await asActor(hala, (db) => prepareAnnualReportExport(db, hala, world.a.yearId)))!;
      const file = await renderExport(prepared, format);
      expect(file.data.length).toBeGreaterThan(1500);
      expect(file.data.subarray(0, 4).toString("latin1")).toBe(format === "pdf" ? "%PDF" : "PK\u0003\u0004");
    }
  });
});

describe("archives et duplication", () => {
  let cancelled: string;

  beforeAll(async () => {
    cancelled = await draftFiche(karim, museumVisit(world, { title: "Visite du planétarium", startDate: "2027-05-11", location: "Planétarium" }));
    await submitAs(karim, cancelled);
    await asActor(karim, (db) => cancelProject(db, karim, cancelled, "Planétarium fermé pour travaux."));
  });

  it("recherche par mots-clés, sans accents, dans les seuls dossiers clos accessibles", async () => {
    const find = async (actor: Actor, f: Partial<ProjectFilters>) => (await asActor(actor, (db) => searchArchives(db, actor, filters(f)))).projects.map((p) => p.id);
    expect(await find(karim, { q: "dechets LITTORAL" })).toEqual([littoral]);
    // Le bilan est indexé : « plastiques » ne figure que dans ses observations.
    expect(await find(lea, { q: "plastiques" })).toEqual([littoral]);
    expect(await find(karim, { q: "planetarium" })).toEqual([cancelled]);
    expect(await find(karim, { q: "planétarium littoral" })).toEqual([]);
    expect(await find(karim, { q: "planétarium", status: "realisee" })).toEqual([]);
    expect(await find(karim, { q: "planétarium", yearId: world.a.yearId, actionType: "sortie" })).toEqual([cancelled]);
    // Les notes internes ne sont pas indexées : la recherche ne les révèle à personne.
    expect(await find(rima, { q: "confidentielle" })).toEqual([]);
    expect(await find(karim, { q: "confidentielle" })).toEqual([]);
    // Une fiche en cours ou validée n'est pas une archive.
    const all = await find(hala, {});
    expect(all).toEqual(expect.arrayContaining([littoral, cancelled]));
    const statuses = (await asActor(hala, (db) => searchArchives(db, hala, filters()))).projects.map((p) => p.status);
    expect(statuses.every((s) => ["realisee", "annulee", "refusee"].includes(s))).toBe(true);
    // Léa n'a pas accès au dossier de Karim ; l'école B ne trouve rien.
    expect(await find(lea, { q: "planétarium" })).toEqual([]);
    for (const outsider of [sarah, omar, yara, jad]) {
      expect(await find(outsider, { q: "littoral" })).toEqual([]);
      expect(await find(outsider, {})).not.toContain(littoral);
    }
  });

  it("duplique un projet sans visas, dates, tâches terminées, pièces, bilan ni médias", async () => {
    const [done, open] = await asActor(karim, async (db) => {
      const first = await createTask(db, karim, littoral, { title: "Réserver le bus", assigneeId: karim.memberId, dueDate: "2026-11-10" });
      await setTaskStatus(db, karim, first, "en_cours");
      await setTaskStatus(db, karim, first, "terminee");
      const second = await createTask(db, karim, littoral, { title: "Rendre les gants au laboratoire", assigneeId: lea.memberId, dueDate: "2026-11-25" });
      return [first, second];
    });
    expect(done).not.toBe(open);

    const copy = await asActor(lea, (db) => duplicateProject(db, lea, littoral));
    const dossier = await asActor(lea, (db) => getDossier(db, lea, copy));
    const { core, fiche } = dossier.project;
    expect(core).toMatchObject({ status: "brouillon", currentVersion: 0, organizerId: lea.memberId, duplicatedFrom: littoral, archivedAt: null });
    expect(fiche.title).toBe("Nettoyage du littoral et tri des déchets (copie)");
    expect(fiche).toMatchObject({ startDate: null, endDate: null, startTime: null, endTime: null, location: "Plage publique", headcount: 27, odd: [12, 14], coorganizerIds: [] });
    expect(fiche.budgetLines).toHaveLength(2);
    expect(dossier.steps).toEqual([]);
    expect(dossier.events.filter((e) => e.kind === "validation")).toEqual([]);
    const { tasks } = await asActor(lea, (db) => listProjectTasks(db, lea, copy));
    expect(tasks.map((t) => ({ title: t.title, status: t.status, origin: t.origin, assigneeId: t.assigneeId, dueDate: t.dueDate }))).toEqual([
      { title: "Rendre les gants au laboratoire", status: "a_faire", origin: "copie", assigneeId: null, dueDate: null },
    ]);
    expect(await asActor(lea, (db) => listProjectMedia(db, lea, copy))).toEqual([]);
    expect(await asActor(lea, (db) => listAttachments(db, lea, copy))).toEqual([]);
    expect((await asActor(lea, (db) => getReview(db, lea, copy))).review).toBeNull();
    expect((await asActor(lea, (db) => listProjectRequests(db, lea, copy, TODAY))).requests).toEqual([]);
    // Le brouillon appartient à Léa : Karim, organisateur de l'original, n'y a pas accès.
    await expectAppError(asActor(karim, (db) => getDossier(db, karim, copy)), "introuvable");
    // L'original est intact.
    expect((await asActor(karim, (db) => loadProject(db, karim, littoral)))?.core.status).toBe("realisee");
  });

  it("ne duplique que ce que la personne peut ouvrir, et seulement pour un enseignant", async () => {
    await expectAppError(asActor(rima, (db) => duplicateProject(db, rima, littoral)), "non_autorise");
    await expectAppError(asActor(lea, (db) => duplicateProject(db, lea, cancelled)), "introuvable");
    await expectAppError(asActor(sarah, (db) => duplicateProject(db, sarah, littoral)), "introuvable");
    // Les notes internes du dossier de Karim suivent dans sa propre copie.
    const own = await asActor(karim, (db) => duplicateProject(db, karim, cancelled));
    expect((await asActor(karim, (db) => loadProject(db, karim, own)))?.fiche.notesInternes).toContain("NOTE-INTERNE-CONFIDENTIELLE");
  });

  it("l'archivage par année est réservé à l'administrateur local, qui ne voit que des nombres", async () => {
    for (const other of [karim, hala, jad]) {
      await expectAppError(asActor(other, (db) => archiveYear(db, other, world.a.yearId)), "non_autorise");
      await expectAppError(asActor(other, (db) => listYearArchives(db, other)), "non_autorise");
    }
    await expectAppError(asActor(omar, (db) => archiveYear(db, omar, world.a.yearId)), "introuvable");
    expect(await asActor(omar, (db) => listYearArchives(db, omar))).toEqual([]);

    const before = (await asActor(nadine, (db) => listYearArchives(db, nadine))).find((y) => y.yearId === world.a.yearId)!;
    expect(before.archived).toBe(0);
    expect(before.closed).toBeGreaterThanOrEqual(2);
    expect(before.open).toBeGreaterThanOrEqual(1);
    const count = await asActor(nadine, (db) => archiveYear(db, nadine, world.a.yearId));
    expect(count).toBe(before.closed);
    expect((await asActor(nadine, (db) => listYearArchives(db, nadine))).find((y) => y.yearId === world.a.yearId)).toEqual({ ...before, closed: 0, archived: count });
    // L'administratrice n'obtient pas pour autant l'accès au contenu des dossiers.
    await expectAppError(asActor(nadine, (db) => getDossier(db, nadine, littoral)), "introuvable");
  });

  it("un dossier archivé quitte les listes, reste consultable et n'est plus modifiable", async () => {
    expect((await asActor(karim, (db) => listProjects(db, karim, "toutes"))).map((p) => p.id)).not.toContain(littoral);
    const archives = await asActor(karim, (db) => searchArchives(db, karim, filters({ q: "littoral" })));
    expect(archives.projects.map((p) => ({ id: p.id, archived: p.archived }))).toEqual([{ id: littoral, archived: true }]);
    // Toujours compté dans les statistiques, avec ses versions, décisions et documents.
    expect((await asActor(karim, (db) => getStatistics(db, karim, filters({ odd: 14 })))).stats.realized).toBe(1);
    const dossier = await asActor(lea, (db) => getDossier(db, lea, littoral));
    expect(dossier.project.core.archivedAt).not.toBeNull();
    expect(dossier.access).toMatchObject({ canView: true, canEdit: false });
    expect(dossier.steps.length).toBeGreaterThan(0);
    expect((await asActor(lea, (db) => getReview(db, lea, littoral))).canEdit).toBe(false);
    expect((await asActor(lea, (db) => listProjectMedia(db, lea, littoral))).length).toBe(2);

    await expectAppError(asActor(karim, (db) => saveReview(db, karim, littoral, review({ observations: "Ajout tardif." }))), "non_autorise");
    await expectAppError(asActor(karim, (db) => addMedia(db, karim, littoral, { filename: "tardif.png", data: demoPng([9, 9, 9]), kind: "photo" })), "non_autorise");
    await expectAppError(asActor(karim, (db) => createTask(db, karim, littoral, { title: "Tâche tardive" })), "non_autorise");
    await expectAppError(asActor(karim, (db) => createRequest(db, karim, littoral, { title: "Rappel", body: "Un rappel pour la lettre.", channels: ["lettre"], dueDate: null, mediaIds: [] })), "non_autorise");
    // La duplication reste possible : c'est une lecture.
    const copy = await asActor(karim, (db) => duplicateProject(db, karim, littoral));
    expect((await asActor(karim, (db) => loadProject(db, karim, copy)))?.core.status).toBe("brouillon");
  });

  it("le désarchivage rend les dossiers à leur état précédent", async () => {
    const count = await asActor(nadine, (db) => unarchiveYear(db, nadine, world.a.yearId));
    expect(count).toBeGreaterThanOrEqual(2);
    expect((await asActor(karim, (db) => listProjects(db, karim, "toutes"))).map((p) => p.id)).toContain(littoral);
    await asActor(karim, (db) => saveReview(db, karim, littoral, review({ participants: 25, observations: "Bilan complété après désarchivage." })));
    const log = await withDb({ schoolId: world.a.schoolId }, (db) =>
      db.query<{ action: string }>("select action from audit_log where school_id = $1 and action like 'annee.%' order by created_at", [world.a.schoolId]),
    );
    expect(log.map((l) => l.action)).toEqual(["annee.archivage", "annee.desarchivage"]);
  });
});
