// Scénarios de démonstration du cahier des charges, exécutés sur une vraie base
// PostgreSQL à travers les services de l'application.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asActor, type Actor } from "@/server/actor";
import { resolveSession, selectActiveSchool, signIn } from "@/server/auth/identity";
import { closePool, withDb } from "@/server/db";
import { decideAs, draftFiche, signInAs, submitAs } from "@/server/demo/builder";
import { addDemoProjects } from "@/server/demo/seed";
import { DEMO_IDENTITIES } from "@/server/demo/identities";
import type { AiProvider } from "@/server/ai";
import { getDocumentFacts, listDocuments, prepareCirculaire, saveDocument } from "@/server/services/documents";
import { listNotifications } from "@/server/services/notifications";
import { countViews, findConflicts, listCalendar, listProjects, loadProject, saveFiche } from "@/server/services/projects";
import { approveRequest, listMyRequests, listRequests, rejectRequest, requestComplement, replyToComplement, submitSchoolRequest } from "@/server/services/schools";
import { loadRules, saveRule } from "@/server/services/workflow-config";
import { inviteMember, listMembers, updateMember } from "@/server/services/members";
import { decideStep, getDossier, openStep, saveFinance, submitProject, IncompleteError } from "@/server/services/workflow";
import { emptyFiche } from "@/domain/fiche";
import { createWorld, expectAppError, museumVisit, person } from "../helpers";

type World = Awaited<ReturnType<typeof createWorld>>;
let world: World;
let seeded: { autreSortieA: string; sortieB: string };
const superAdminProfile = DEMO_IDENTITIES.find((i) => i.key === "superadmin")!;

beforeAll(async () => {
  world = await createWorld();
  seeded = await addDemoProjects(world);
}, 120_000);

afterAll(async () => {
  await closePool();
});

describe("Scénario 1 — inscription, approbation et accès", () => {
  it("refuse l'accès aux projets tant que l'école n'est pas approuvée, puis nomme le demandeur administrateur", async () => {
    const profile = {
      msTenantId: randomUUID(), msObjectId: randomUUID(), displayName: "Tarek Salameh",
      email: `tarek.${randomUUID().slice(0, 6)}@littoral.example`,
    };
    const requester = await signInAs(profile);
    expect(requester.actor).toBeNull();
    const requestId = await submitSchoolRequest(requester.identity, {
      schoolName: "École du Littoral", contactEmail: profile.email, requesterFunction: "Directeur", timezone: "Asia/Beirut",
    });

    // Avant approbation : statut consultable, aucun espace, aucun projet.
    const before = await signInAs(profile);
    expect(before.actor).toBeNull();
    expect((await listMyRequests(before.identity))[0].status).toBe("en_attente");
    const projectsSeen = await withDb({ userId: before.identity.userId }, (db) => db.query("select id from projects"));
    expect(projectsSeen).toHaveLength(0);

    // Une seule demande ouverte à la fois.
    await expectAppError(
      submitSchoolRequest(before.identity, { schoolName: "Doublon", contactEmail: profile.email, requesterFunction: "Directeur", timezone: "Asia/Beirut" }),
      "conflit",
    );

    // Le demandeur ne peut pas s'approuver lui-même.
    await expectAppError(approveRequest(before.identity, requestId), "non_autorise");

    const superAdmin = await signInAs(superAdminProfile);
    expect(superAdmin.identity.platformAdmin).toBe(true);
    await requestComplement(superAdmin.identity, requestId, "Merci de préciser l'adresse de l'établissement.");
    expect((await listMyRequests(before.identity))[0].status).toBe("complement_demande");
    await replyToComplement(before.identity, requestId, "12 rue de la Mer, Jounieh.");

    const schoolId = await approveRequest(superAdmin.identity, requestId);
    // Rejouer l'approbation ne crée aucun doublon.
    expect(await approveRequest(superAdmin.identity, requestId)).toBe(schoolId);
    const schools = await withDb({ userId: superAdmin.identity.userId, platformAdmin: true }, (db) =>
      db.query("select id from schools where request_id = $1", [requestId]),
    );
    expect(schools).toHaveLength(1);

    const after = await signInAs(profile);
    expect(after.actor?.schoolId).toBe(schoolId);
    expect(after.actor?.roles).toEqual(["admin"]);
    const members = await asActor(after.actor!, (db) => listMembers(db, after.actor!));
    expect(members).toHaveLength(1);
    // Un circuit par défaut existe d'emblée ; l'administrateur peut configurer ses règles.
    const rules = await asActor(after.actor!, (db) => loadRules(db, schoolId));
    expect(rules.filter((r) => r.isDefault)).toHaveLength(1);
  });

  it("un refus est motivé et ne crée aucun établissement", async () => {
    const profile = { msTenantId: randomUUID(), msObjectId: randomUUID(), displayName: "Refusé", email: `refuse.${randomUUID().slice(0, 6)}@x.example` };
    const requester = await signInAs(profile);
    const requestId = await submitSchoolRequest(requester.identity, { schoolName: "École fantôme", contactEmail: profile.email, requesterFunction: "Inconnu", timezone: "Asia/Beirut" });
    const superAdmin = await signInAs(superAdminProfile);
    await expectAppError(rejectRequest(superAdmin.identity, requestId, ""), "invalide");
    await rejectRequest(superAdmin.identity, requestId, "Établissement non vérifiable.");
    await expectAppError(approveRequest(superAdmin.identity, requestId), "conflit");
    expect((await signInAs(profile)).actor).toBeNull();
    expect((await listRequests(superAdmin.identity)).find((r) => r.id === requestId)?.status).toBe("refusee");
  });

  it("le premier inscrit n'est jamais super-administrateur ; seule la configuration le désigne", async () => {
    const someone = await signInAs(world.profiles["a-admin"]);
    expect(someone.identity.platformAdmin).toBe(false);
    await expectAppError(listRequests(someone.identity), "non_autorise");
  });

  it("le super-administrateur gère les établissements sans voir leurs dossiers", async () => {
    const superAdmin = await signInAs(superAdminProfile);
    expect(superAdmin.actor).toBeNull();
    const rows = await withDb({ userId: superAdmin.identity.userId, platformAdmin: true }, async (db) => ({
      projects: await db.query("select id from projects"),
      members: await db.query("select id from memberships"),
      schools: await db.query("select id from schools"),
    }));
    expect(rows.projects).toHaveLength(0);
    expect(rows.members).toHaveLength(0);
    expect(rows.schools.length).toBeGreaterThanOrEqual(2);
  });

  it("une personne de la même organisation Microsoft sans autorisation locale ne voit aucun dossier", async () => {
    const visitor = await signInAs(world.profiles["a-sans-acces"]);
    expect(visitor.actor).toBeNull();
    const session = await resolveSession(visitor.token);
    expect(session?.memberships).toHaveLength(0);
    // Même en visant explicitement l'école A, la sélection est refusée.
    expect(await selectActiveSchool(visitor.token, world.a.schoolId)).toBe(false);
    const seen = await withDb({ userId: visitor.identity.userId }, (db) => db.query("select id from projects"));
    expect(seen).toHaveLength(0);
  });

  it("une invitation ne se rattache qu'à l'adresse exacte, dans l'organisation Microsoft de l'école", async () => {
    const admin = await person(world, "a-admin");
    const email = `nouvelle.${world.tag}@cedres.example`;
    await asActor(admin, (db) => inviteMember(db, admin, { email, displayName: "Nouvelle Collègue", roles: ["enseignant"] }));
    // Même adresse, mais autre organisation Microsoft : aucun accès.
    const intruder = await signInAs({ msTenantId: randomUUID(), msObjectId: randomUUID(), displayName: "Intrus", email });
    expect(intruder.actor).toBeNull();
    // Même organisation, même domaine, autre adresse : aucun accès.
    const colleague = await signInAs({ msTenantId: world.profiles["a-admin"].msTenantId, msObjectId: randomUUID(), displayName: "Autre", email: `autre.${world.tag}@cedres.example` });
    expect(colleague.actor).toBeNull();
    // La bonne personne obtient l'accès à sa première connexion.
    const invited = await signInAs({ msTenantId: world.profiles["a-admin"].msTenantId, msObjectId: randomUUID(), displayName: "Nouvelle Collègue", email });
    expect(invited.actor?.schoolId).toBe(world.a.schoolId);
    expect(invited.actor?.roles).toEqual(["enseignant"]);
  });

  it("l'école B conserve ses propres règles", async () => {
    const adminA = await person(world, "a-admin");
    const adminB = await person(world, "b-admin");
    const rulesA = await asActor(adminA, (db) => loadRules(db, adminA.schoolId));
    const rulesB = await asActor(adminB, (db) => loadRules(db, adminB.schoolId));
    expect(rulesA.map((r) => r.name)).toContain("Sortie à partir de 300 USD — trois visas");
    expect(rulesB.map((r) => r.name)).not.toContain("Sortie à partir de 300 USD — trois visas");
    expect(rulesB.map((r) => r.name)).toContain("Toute sortie — deux visas");
    // Un administrateur de B qui viserait l'école A n'obtient rien.
    const leak = await asActor(adminB, (db) => loadRules(db, adminA.schoolId));
    expect(leak).toHaveLength(0);
  });

  it("le retrait d'un rôle prend effet immédiatement et l'école garde un administrateur", async () => {
    const admin = await person(world, "a-admin");
    await expectAppError(
      asActor(admin, (db) => updateMember(db, admin, admin.memberId, { displayName: admin.displayName, roles: ["enseignant"], cycleIds: [] })),
      "conflit",
    );
    const cpe = await signInAs(world.profiles["a-vie-scolaire"], world.a.schoolId);
    await asActor(admin, (db) => updateMember(db, admin, cpe.actor!.memberId, { displayName: cpe.actor!.displayName, roles: ["vie_scolaire"], cycleIds: [], disabled: true }));
    expect((await resolveSession(cpe.token))?.actor).toBeNull();
    await asActor(admin, (db) => updateMember(db, admin, cpe.actor!.memberId, { displayName: cpe.actor!.displayName, roles: ["vie_scolaire"], cycleIds: [] }));
    expect((await resolveSession(cpe.token))?.actor?.roles).toEqual(["vie_scolaire"]);
    const audit = await asActor(admin, (db) => db.query("select action from audit_log where action = 'membre.droits_modifies'"));
    expect(audit.length).toBeGreaterThanOrEqual(2);
  });
});

describe("Scénario 2 — circuits configurables", () => {
  async function circuitFor(teacher: Actor, fiche: Parameters<typeof draftFiche>[1]) {
    const id = await draftFiche(teacher, fiche);
    await submitAs(teacher, id);
    const dossier = await asActor(teacher, (db) => getDossier(db, teacher, id));
    return { id, dossier, steps: dossier.steps.map((s) => s.role), mode: dossier.versions[0].circuit.mode };
  }

  it("une intervention gratuite suit un seul visa", async () => {
    const karim = await person(world, "a-enseignant");
    const { steps, mode } = await circuitFor(karim, {
      title: "Intervention d'un apiculteur", actionType: "intervention", schoolYearId: world.a.yearId,
      objectifs: "Comprendre la pollinisation.", classIds: [world.a.classes["6e A"]], headcount: 25,
      description: "Une heure d'échange.", startDate: "2027-04-06", startTime: "09:00", endTime: "10:00",
      roomId: world.a.items["salle:Salle polyvalente"], budgetStatus: "gratuit",
    });
    expect(mode).toBe("regle");
    expect(steps).toEqual(["direction_cycle"]);
  });

  it("une sortie à 300 USD exactement passe par trois visas ; à 299,99 USD, non", async () => {
    const karim = await person(world, "a-enseignant");
    const at = await circuitFor(karim, museumVisit(world, {
      title: "Sortie au seuil", startDate: "2027-05-04", headcount: 20,
      budgetLines: [{ label: "Bus", amount: 300, currency: "USD", basis: "global", payer: "etablissement" }],
    }));
    expect(at.steps).toEqual(["direction_cycle", "finance", "chef_etablissement"]);
    const below = await circuitFor(karim, museumVisit(world, {
      title: "Sortie sous le seuil", startDate: "2027-05-11", headcount: 20,
      budgetLines: [{ label: "Bus", amount: 299.99, currency: "USD", basis: "global", payer: "etablissement" }],
    }));
    expect(below.mode).toBe("defaut");
    expect(below.steps).toEqual(["chef_etablissement"]);
  });

  it("un budget inconnu ou dans une devise sans règle impose un examen explicite, avec visa motivé", async () => {
    const karim = await person(world, "a-enseignant");
    const unknown = await circuitFor(karim, museumVisit(world, { title: "Sortie non chiffrée", startDate: "2027-05-18", budgetStatus: "inconnu", budgetLines: [] }));
    expect(unknown.mode).toBe("examen_explicite");
    const lbp = await circuitFor(karim, museumVisit(world, {
      title: "Sortie en livres", startDate: "2027-05-25",
      budgetLines: [{ label: "Bus", amount: 9000000, currency: "LBP", basis: "global", payer: "etablissement" }],
    }));
    expect(lbp.mode).toBe("examen_explicite");
    const chef = await person(world, "a-chef");
    await expectAppError(decideAs(chef, lbp.id, "valider", ""), "invalide");
    await decideAs(chef, lbp.id, "valider", "Montant vérifié avec le service financier.");
  });

  it("modifier une règle ne concerne que les nouveaux dépôts et préserve les décisions prises", async () => {
    // Jeu de test indépendant : une école à part.
    const other = await createWorld();
    const admin = await person(other, "a-admin");
    const teacher = await person(other, "a-enseignant");
    const direction = await person(other, "a-direction");
    const fiche = (title: string, date: string) => museumVisit(other, { title, startDate: date });

    const first = await draftFiche(teacher, fiche("Dossier déposé avant la modification", "2027-06-01"));
    await submitAs(teacher, first);
    await decideAs(direction, first, "valider", "Vu.");

    // L'administrateur relève le seuil à 500 USD depuis l'écran des circuits.
    await asActor(admin, async (db) => {
      const rules = await loadRules(db, admin.schoolId);
      const rule = rules.find((r) => r.name.startsWith("Sortie à partir de 300 USD"))!;
      await saveRule(db, admin, {
        id: rule.id, name: "Sortie à partir de 500 USD — trois visas", actionType: rule.actionType, cycleId: rule.cycleId,
        budgetMode: rule.budgetMode, criterion: rule.criterion, currency: rule.currency, amountMin: 500, amountMax: null,
        steps: rule.steps.map((s) => ({ role: s.role, memberId: s.memberId, label: s.label })),
      });
    });

    // Le dossier déjà déposé garde son circuit à trois visas et le visa accordé.
    const before = await asActor(teacher, (db) => getDossier(db, teacher, first));
    expect(before.steps.map((s) => s.status)).toEqual(["validee", "recue", "a_venir"]);
    expect(before.versions[0].circuit.ruleName).toBe("Sortie à partir de 300 USD — trois visas");

    // Un nouveau dépôt à 360 USD relève désormais du circuit par défaut.
    const second = await draftFiche(teacher, fiche("Dossier déposé après la modification", "2027-06-08"));
    await submitAs(teacher, second);
    const after = await asActor(teacher, (db) => getDossier(db, teacher, second));
    expect(after.versions[0].circuit.mode).toBe("defaut");
    expect(after.steps.map((s) => s.role)).toEqual(["chef_etablissement"]);
  });

  it("seul l'administrateur local configure les circuits", async () => {
    const karim = await person(world, "a-enseignant");
    await expectAppError(
      asActor(karim, (db) => saveRule(db, karim, {
        name: "Règle pirate", actionType: null, cycleId: null, budgetMode: "indifferent", criterion: null, currency: null,
        amountMin: null, amountMax: null, steps: [{ role: "finance", memberId: null, label: "" }],
      })),
      "non_autorise",
    );
  });
});

describe("Scénarios 3 à 5 — « Visite du musée des sciences »", () => {
  let karim: Actor;
  let projectId: string;

  beforeAll(async () => {
    karim = await person(world, "a-enseignant");
    projectId = await draftFiche(karim, museumVisit(world));
  });

  it("scénario 3 : 240 USD pour les familles, 360 USD au total, circulaire à 10 USD par élève sans note interne", async () => {
    const project = await asActor(karim, (db) => loadProject(db, karim, projectId));
    expect(project.budget.totals[0]).toMatchObject({ currency: "USD", schoolCents: 12000, familiesCents: 24000, totalCents: 36000 });

    const proposal = await asActor(karim, (db) => prepareCirculaire(db, karim, projectId));
    expect(proposal.origin).toBe("gabarit");
    expect(proposal.notice).toContain("Généré sans IA");
    expect(proposal.content).toContain("10 USD par élève");
    expect(proposal.content).toContain("4e B");
    expect(proposal.content).not.toContain("NOTE-INTERNE");
    expect(proposal.content).not.toContain("120");
    expect(proposal.content).not.toContain("360");
    // Rien n'est enregistré avant l'accord de l'utilisateur.
    expect(await asActor(karim, (db) => listDocuments(db, karim, projectId))).toHaveLength(0);
    const facts = await asActor(karim, (db) => getDocumentFacts(db, karim, projectId));
    expect(JSON.stringify(facts)).not.toContain("NOTE-INTERNE");
  });

  it("scénario 3 bis : le connecteur IA est appelé avec des données minimisées et son résultat reste une proposition", async () => {
    const seen: string[] = [];
    const fake: AiProvider = {
      model: "modele-de-test",
      async ping() {},
      async writeDocument(_kind, data) {
        seen.push(JSON.stringify(data));
        return "Madame, Monsieur, la classe de 4e B visitera le musée des sciences. Participation : 10 USD par élève. Coupon-réponse.";
      },
      async proposeTasks() {
        return [];
      },
      async rewrite(selection) {
        return selection;
      },
    };
    const proposal = await asActor(karim, (db) => prepareCirculaire(db, karim, projectId, fake));
    expect(proposal.origin).toBe("ia");
    expect(seen[0]).not.toContain("NOTE-INTERNE");
    // Ni le détail du budget, ni les encadrants : seulement ce que les familles liront.
    expect(seen[0]).not.toContain("360");
    expect(seen[0]).not.toContain("accompagnateurs");
    expect(await asActor(karim, (db) => listDocuments(db, karim, projectId))).toHaveLength(0);
    // Si le fournisseur échoue, le gabarit local prend le relais.
    const failing: AiProvider = {
      ...fake,
      async writeDocument(): Promise<string> {
        throw new Error("panne");
      },
    };
    const fallback = await asActor(karim, (db) => prepareCirculaire(db, karim, projectId, failing));
    expect(fallback.origin).toBe("gabarit");
  });

  it("scénario 4 : le chevauchement avec l'autre sortie de la 4e B est signalé, puis disparaît le 10 février", async () => {
    const conflicts = await asActor(karim, (db) => findConflicts(db, karim, projectId));
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].resources).toEqual([{ kind: "classe", label: "4e B" }]);
    expect(conflicts[0].slot).toContain("mardi 9 février 2027, de 10 h à 11 h");
    // L'activité identique de l'école B n'apparaît nulle part dans l'école A.
    expect(conflicts.map((c) => c.projectId)).not.toContain(seeded.sortieB);

    // Circulaire intégrée au dossier avant le changement de date.
    const proposal = await asActor(karim, (db) => prepareCirculaire(db, karim, projectId));
    await asActor(karim, (db) => saveDocument(db, karim, { projectId, kind: "circulaire", title: proposal.title, content: proposal.content, origin: proposal.origin }));

    const fiche = (await asActor(karim, (db) => loadProject(db, karim, projectId))).fiche;
    await asActor(karim, (db) => saveFiche(db, karim, projectId, { ...fiche, startDate: "2027-02-10" }));
    expect(await asActor(karim, (db) => findConflicts(db, karim, projectId))).toHaveLength(0);

    // Le courrier qui mentionne encore le 9 février est marqué « À revérifier », sans être écrasé.
    const documents = await asActor(karim, (db) => listDocuments(db, karim, projectId));
    expect(documents[0].needsReview).toBe(true);
    expect(documents[0].content).toContain("9 février");
  });

  it("scénario 4 bis : deux créneaux qui se touchent sans se chevaucher restent possibles", async () => {
    const lea = await person(world, "a-enseignante2");
    const touching = await draftFiche(lea, museumVisit(world, {
      title: "Atelier juste après la rencontre", startDate: "2027-02-09", startTime: "11:00", endTime: "12:00", budgetStatus: "gratuit", budgetLines: [],
    }));
    const conflicts = await asActor(lea, (db) => findConflicts(db, lea, touching));
    // Aucun conflit de classe avec la rencontre de 10 h à 11 h (même 4e B)…
    expect(conflicts.flatMap((c) => c.resources).filter((r) => r.kind === "classe")).toHaveLength(0);
    // … en revanche une minute de recouvrement est signalée, ainsi que la personne mobilisée.
    const f = (await asActor(lea, (db) => loadProject(db, lea, touching))).fiche;
    await asActor(lea, (db) => saveFiche(db, lea, touching, { ...f, startTime: "10:59" }));
    const overlapping = await asActor(lea, (db) => findConflicts(db, lea, touching));
    expect(overlapping).toHaveLength(1);
    expect(overlapping[0].resources.map((r) => r.kind).sort()).toEqual(["classe", "personne"]);
  });

  it("scénario 4 ter : un brouillon privé en conflit n'est jamais divulgué", async () => {
    const lea = await person(world, "a-enseignante2");
    const mine = await draftFiche(lea, museumVisit(world, { title: "Brouillon de Léa", startDate: "2027-02-10", startTime: "09:00", endTime: "10:00", budgetStatus: "gratuit", budgetLines: [] }));
    const conflicts = await asActor(lea, (db) => findConflicts(db, lea, mine));
    // Le brouillon de Karim (10 février, 8 h – 13 h) n'est pas encore déposé.
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].title).toBeNull();
    expect(conflicts[0].projectId).toBeNull();
    expect(conflicts[0].slot).toContain("mercredi 10 février 2027");
    // Et il n'apparaît pas dans le calendrier partagé de Léa.
    const calendar = await asActor(lea, (db) => listCalendar(db, lea, "2027-02-01", "2027-02-28"));
    expect(calendar.map((e) => e.id)).not.toContain(projectId);
    await expectAppError(asActor(lea, (db) => getDossier(db, lea, projectId)), "introuvable");
  });

  it("scénario 5 : dépôt, retour motivé, correction, trois visas dans l'ordre, historique conservé", async () => {
    const direction = await person(world, "a-direction");
    const finance = await person(world, "a-finance");
    const chef = await person(world, "a-chef");

    expect(await submitAs(karim, projectId)).toBe(1);
    let dossier = await asActor(karim, (db) => getDossier(db, karim, projectId));
    expect(dossier.steps.map((s) => [s.role, s.status])).toEqual([
      ["direction_cycle", "recue"], ["finance", "a_venir"], ["chef_etablissement", "a_venir"],
    ]);
    expect(dossier.current?.approvers).toEqual(["Rima Saad"]);
    // Déposée : la fiche n'est plus modifiable.
    await expectAppError(asActor(karim, (db) => saveFiche(db, karim, projectId, dossier.project.fiche)), "non_autorise");

    // La directrice du primaire n'est pas concernée par une classe de collège.
    const primaire = await person(world, "a-direction-primaire");
    await expectAppError(asActor(primaire, (db) => getDossier(db, primaire, projectId)), "introuvable");

    // « Reçue, non ouverte » puis « en cours d'examen » à la première ouverture.
    expect((await asActor(direction, (db) => countViews(db, direction)))["a-valider"]).toBeGreaterThanOrEqual(1);
    expect((await asActor(direction, (db) => listNotifications(db, direction))).some((n) => n.title.includes("Visite du musée"))).toBe(true);
    // Le service financier voit le dossier mais ne peut pas décider avant son tour.
    const early = await asActor(finance, (db) => getDossier(db, finance, projectId));
    expect(early.current?.canDecide).toBe(false);
    await expectAppError(
      asActor(finance, (db) => decideStep(db, finance, { projectId, stepId: early.current!.step.id, versionNo: 1, decision: "valider", comment: "" })),
      "non_autorise",
    );
    expect(await asActor(direction, (db) => openStep(db, direction, projectId))).toBe(true);
    dossier = await asActor(karim, (db) => getDossier(db, karim, projectId));
    expect(dossier.current?.step.status).toBe("en_examen");

    // Un retour doit être motivé.
    await expectAppError(decideAs(direction, projectId, "complements", ""), "invalide");
    await decideAs(direction, projectId, "complements", "Merci de préciser le lieu de rendez-vous et l'heure d'arrivée des élèves.");
    dossier = await asActor(karim, (db) => getDossier(db, karim, projectId));
    expect(dossier.project.core.status).toBe("a_completer");
    expect(dossier.access.canEdit).toBe(true);
    expect((await asActor(karim, (db) => listNotifications(db, karim))).some((n) => n.kind === "complements")).toBe(true);

    // Correction et nouveau dépôt : la fiche revient à la personne qui a demandé la correction.
    await asActor(karim, (db) => saveFiche(db, karim, projectId, { ...dossier.project.fiche, meetingPoint: "Portail principal, à 7 h 45" }));
    expect(await submitAs(karim, projectId)).toBe(2);
    dossier = await asActor(karim, (db) => getDossier(db, karim, projectId));
    const v2 = dossier.steps.filter((s) => s.versionNo === 2);
    expect(v2[0].status).toBe("recue");
    expect(v2[0].memberName).toBe("Rima Saad");
    // La décision de la version 1 reste attachée à la version 1.
    const v1 = dossier.steps.filter((s) => s.versionNo === 1);
    expect(v1[0]).toMatchObject({ status: "complements", decidedByName: "Rima Saad" });
    expect(v1[0].comment).toContain("lieu de rendez-vous");

    // Une décision portant sur la version dépassée est rejetée.
    await expectAppError(
      asActor(direction, (db) => decideStep(db, direction, { projectId, stepId: v1[0].id, versionNo: 1, decision: "valider", comment: "" })),
      "conflit",
    );

    // L'enseignant ne peut pas valider sa propre demande, même avec le rôle requis.
    const admin = await person(world, "a-admin");
    await asActor(admin, (db) => updateMember(db, admin, karim.memberId, { displayName: karim.displayName, roles: ["enseignant", "direction_cycle", "finance", "chef_etablissement"], cycleIds: [] }));
    const karimPlus = await person(world, "a-enseignant");
    expect(karimPlus.roles).toContain("chef_etablissement");
    const self = await asActor(karimPlus, (db) => getDossier(db, karimPlus, projectId));
    expect(self.current?.canDecide).toBe(false);
    await expectAppError(
      asActor(karimPlus, (db) => decideStep(db, karimPlus, { projectId, stepId: v2[0].id, versionNo: 2, decision: "valider", comment: "" })),
      "non_autorise",
    );
    // … ni modifier la partie réservée au service financier.
    await expectAppError(
      asActor(karimPlus, (db) => saveFinance(db, karimPlus, projectId, { lines: [], notes: "Je m'accorde le budget." })),
      "non_autorise",
    );
    await asActor(admin, (db) => updateMember(db, admin, karim.memberId, { displayName: karim.displayName, roles: ["enseignant"], cycleIds: [] }));

    // Les trois responsables valident dans l'ordre configuré.
    await decideAs(direction, projectId, "valider", "Lieu de rendez-vous précisé, accord.");
    // Double décision impossible.
    await expectAppError(
      asActor(direction, (db) => decideStep(db, direction, { projectId, stepId: v2[0].id, versionNo: 2, decision: "valider", comment: "" })),
      "conflit",
    );
    expect((await asActor(karim, (db) => getDossier(db, karim, projectId))).project.core.status).toBe("deposee");
    await asActor(finance, (db) => saveFinance(db, finance, projectId, {
      lines: [
        { label: "Participation des familles", amount: 240, currency: "USD", nature: "recette", phase: "previsionnel", payer: "familles" },
        { label: "Location du bus", amount: 120, currency: "USD", nature: "depense", phase: "previsionnel", payer: "etablissement" },
      ],
      notes: "Budget conforme.",
    }));
    await decideAs(finance, projectId, "valider", "Budget conforme.");
    expect((await asActor(karim, (db) => getDossier(db, karim, projectId))).project.core.status).toBe("deposee");
    await decideAs(chef, projectId, "valider", "Bonne sortie.");

    // Après déconnexion et reconnexion : version, date, avis et historique sont conservés.
    const again = await person(world, "a-enseignant");
    const final = await asActor(again, (db) => getDossier(db, again, projectId));
    expect(final.project.core.status).toBe("validee");
    expect(final.project.core.currentVersion).toBe(2);
    expect(final.project.fiche.startDate).toBe("2027-02-10");
    expect(final.project.fiche.meetingPoint).toBe("Portail principal, à 7 h 45");
    expect(final.steps.filter((s) => s.versionNo === 2).map((s) => [s.status, s.decidedByName])).toEqual([
      ["validee", "Rima Saad"], ["validee", "Georges Nassar"], ["validee", "Hala Farah"],
    ]);
    expect(final.finance.totals[0]).toMatchObject({ recettesCents: 24000, depensesCents: 12000, soldeCents: 12000 });
    const kinds = final.events.map((e) => e.kind);
    for (const kind of ["creation", "depot", "ouverture", "complements", "nouvelle_version", "visa", "validation"]) {
      expect(kinds).toContain(kind);
    }
    // Le calendrier partagé montre désormais l'action comme confirmée, le 10 février.
    const cpe = await person(world, "a-vie-scolaire");
    const event = (await asActor(cpe, (db) => listCalendar(db, cpe, "2027-02-01", "2027-02-28"))).find((e) => e.id === projectId);
    expect(event).toMatchObject({ kind: "confirme", startDate: "2027-02-10", canOpen: false });
    // L'historique est en ajout seul, y compris pour l'application.
    await expect(withDb({ userId: again.userId, schoolId: again.schoolId }, (db) => db.query("delete from project_events"))).rejects.toThrow(/permission denied/);
  });

  it("le dépôt contrôle la complétude côté serveur", async () => {
    const id = await draftFiche(karim, { title: "Fiche incomplète" });
    const error = await asActor(karim, (db) => submitProject(db, karim, id)).catch((e) => e);
    expect(error).toBeInstanceOf(IncompleteError);
    expect((error as IncompleteError).missing.map((m) => m.field)).toEqual(
      expect.arrayContaining(["actionType", "objectifs", "classIds", "headcount", "description", "startDate", "budgetStatus"]),
    );
  });

  it("un changement de coût à la correction recalcule le circuit et redemande tous les visas", async () => {
    const direction = await person(world, "a-direction");
    const id = await draftFiche(karim, museumVisit(world, { title: "Sortie dont le coût change", startDate: "2027-06-15" }));
    await submitAs(karim, id);
    await decideAs(direction, id, "valider", "Vu.");
    const finance = await person(world, "a-finance");
    await decideAs(finance, id, "complements", "Le devis du bus a changé, merci de l'actualiser.");
    const fiche = (await asActor(karim, (db) => loadProject(db, karim, id))).fiche;
    fiche.budgetLines[0].amount = 150;
    await asActor(karim, (db) => saveFiche(db, karim, id, fiche));
    await submitAs(karim, id);
    const dossier = await asActor(karim, (db) => getDossier(db, karim, id));
    expect(dossier.steps.filter((s) => s.versionNo === 2).map((s) => [s.status, s.carried])).toEqual([
      ["recue", false], ["a_venir", false], ["a_venir", false],
    ]);
  });
});

describe("Scénario 6 — isolation entre établissements", () => {
  it("un utilisateur de l'école B ne peut ni consulter, ni modifier, ni retrouver une fiche de l'école A", async () => {
    const karim = await person(world, "a-enseignant");
    const sarah = await person(world, "b-enseignante");
    const omar = await person(world, "b-admin");
    const target = seeded.autreSortieA;

    for (const intruder of [sarah, omar]) {
      await expectAppError(asActor(intruder, (db) => getDossier(db, intruder, target)), "introuvable");
      await expectAppError(asActor(intruder, (db) => saveFiche(db, intruder, target, emptyFiche())), "introuvable");
      await expectAppError(asActor(intruder, (db) => submitProject(db, intruder, target)), "introuvable");
      await expectAppError(asActor(intruder, (db) => prepareCirculaire(db, intruder, target)), "introuvable");
      await expectAppError(asActor(intruder, (db) => listDocuments(db, intruder, target)), "introuvable");
      await expectAppError(asActor(intruder, (db) => saveFinance(db, intruder, target, { lines: [], notes: "" })), "introuvable");
      const found = await asActor(intruder, (db) => listProjects(db, intruder, "toutes", { search: "autrice" }));
      expect(found.map((p) => p.id)).not.toContain(target);
      const calendar = await asActor(intruder, (db) => listCalendar(db, intruder, "2027-01-01", "2027-12-31"));
      expect(calendar.map((e) => e.id)).not.toContain(target);
    }
    // À l'inverse, l'école A ne voit rien de l'école B.
    const fromA = await asActor(karim, (db) => listCalendar(db, karim, "2027-01-01", "2027-12-31"));
    expect(fromA.map((e) => e.id)).not.toContain(seeded.sortieB);
  });

  it("la base elle-même refuse les lectures et écritures croisées (politiques RLS)", async () => {
    const sarah = await person(world, "b-enseignante");
    const ctx = { userId: sarah.userId, schoolId: sarah.schoolId };
    const tables = ["projects", "project_versions", "approval_steps", "project_events", "budget_lines", "documents", "notifications", "classes", "workflow_rules", "ref_items", "school_years"];
    for (const table of tables) {
      const rows = await withDb(ctx, (db) => db.query(`select 1 from ${table} where school_id = $1`, [world.a.schoolId]));
      expect(rows, table).toHaveLength(0);
    }
    const updated = await withDb(ctx, (db) => db.query("update projects set title = 'piraté' where id = $1 returning id", [seeded.autreSortieA]));
    expect(updated).toHaveLength(0);
    await expect(
      withDb(ctx, (db) => db.query("insert into projects (school_id, organizer_id, title) values ($1, $2, 'intrus')", [world.a.schoolId, sarah.memberId])),
    ).rejects.toThrow(/row-level security/);
    // Les membres et les comptes de l'école A restent invisibles.
    const members = await withDb(ctx, (db) => db.query("select 1 from memberships where school_id = $1", [world.a.schoolId]));
    expect(members).toHaveLength(0);
    const users = await withDb(ctx, (db) => db.query("select email from users where email like $1", [`%.${world.tag}@cedres.example`]));
    expect(users).toHaveLength(0);
    // Sans établissement actif, aucune donnée métier n'est lisible.
    const none = await withDb({ userId: sarah.userId }, (db) => db.query("select 1 from projects"));
    expect(none).toHaveLength(0);
  });

  it("une référence à une classe d'une autre école est écartée à l'enregistrement", async () => {
    const sarah = await person(world, "b-enseignante");
    const id = await draftFiche(sarah, { title: "Fiche avec référence étrangère", classIds: [world.a.classes["4e B"], world.b.classes["4e B"]] });
    const project = await asActor(sarah, (db) => loadProject(db, sarah, id));
    expect(project.fiche.classIds).toEqual([world.b.classes["4e B"]]);
  });

  it("une personne autorisée dans deux écoles choisit explicitement son espace actif", async () => {
    const adminB = await person(world, "b-admin");
    const karimProfile = world.profiles["a-enseignant"];
    // L'école B partage ici une autre organisation : l'invitation ne s'y rattache pas.
    await asActor(adminB, (db) => inviteMember(db, adminB, { email: karimProfile.email, displayName: "Karim Haddad", roles: ["enseignant"] }));
    let session = await resolveSession((await signIn(karimProfile)).token);
    expect(session?.memberships).toHaveLength(1);

    // Cas de deux écoles dans la même organisation Microsoft.
    const twin = await createWorld();
    await withDb({ userId: (await signInAs(superAdminProfile)).identity.userId, platformAdmin: true }, (db) =>
      db.query("update schools set ms_tenant_id = $2 where id = $1", [twin.b.schoolId, twin.profiles["a-admin"].msTenantId]),
    );
    const twinAdminB = await person(twin, "b-admin");
    const shared = twin.profiles["a-enseignant"];
    await asActor(twinAdminB, (db) => inviteMember(db, twinAdminB, { email: shared.email, displayName: shared.displayName, roles: ["enseignant"] }));
    const { token } = await signIn(shared);
    session = await resolveSession(token);
    expect(session?.memberships).toHaveLength(2);
    expect(session?.actor).toBeNull(); // aucun espace choisi d'office
    expect(await selectActiveSchool(token, twin.b.schoolId)).toBe(true);
    expect((await resolveSession(token))?.actor?.schoolId).toBe(twin.b.schoolId);
    expect(await selectActiveSchool(token, twin.a.schoolId)).toBe(true);
    expect((await resolveSession(token))?.actor?.schoolId).toBe(twin.a.schoolId);
  });
});
