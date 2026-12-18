// Jeu de données fictives : deux écoles, des comptes distincts, quelques fiches.

import { withDb } from "../db";
import type { VerifiedProfile } from "../auth/identity";
import { submitSchoolRequest } from "../services/schools";
import { asActor } from "../actor";
import { createRequest } from "../services/communication";
import { addMedia, setMediaRights } from "../services/media";
import { savePeriod } from "../services/periods";
import { saveReview } from "../services/reviews";
import { markRealized } from "../services/workflow";
import { createTask, saveTaskTemplate } from "../services/tasks";
import { saveRule } from "../services/workflow-config";
import {
  actorOf,
  buildSchool,
  decideAs,
  demoPng,
  draftFiche,
  installDemoRulesA,
  signInAs,
  submitAs,
  validateFully,
  type SchoolKit,
} from "./builder";
import { DEMO_IDENTITIES, type DemoIdentity } from "./identities";

export type DemoWorld = {
  profiles: Record<string, VerifiedProfile>;
  a: SchoolKit;
  b: SchoolKit;
};

const STRUCTURE = [
  { cycle: "Primaire", level: "CM2", classes: ["CM2 A"] },
  { cycle: "Collège", level: "6e", classes: ["6e A", "6e B"] },
  { cycle: "Collège", level: "5e", classes: ["5e A"] },
  { cycle: "Collège", level: "4e", classes: ["4e A", "4e B"] },
  { cycle: "Collège", level: "3e", classes: ["3e A"] },
  { cycle: "Lycée", level: "Seconde", classes: ["2de A"] },
  { cycle: "Lycée", level: "Terminale", classes: ["Tle A"] },
];

const DISCIPLINES = [
  "Français", "Mathématiques", "Histoire-géographie", "Sciences de la vie et de la Terre",
  "Physique-chimie", "Langues vivantes", "Arts plastiques", "Éducation physique et sportive",
];

/**
 * Construit les deux écoles. `map` permet aux tests de substituer des identités
 * uniques à celles de la démonstration.
 */
export async function buildDemoWorld(
  map: (identity: DemoIdentity) => VerifiedProfile = (i) => i,
  options: { schoolSuffix?: string } = {},
): Promise<DemoWorld> {
  const profiles = Object.fromEntries(DEMO_IDENTITIES.map((i) => [i.key, map(i)]));
  const p = (key: string) => profiles[key];
  const suffix = options.schoolSuffix ?? "";
  // La super-administratrice est désignée par configuration : son identité ne change jamais.
  const superAdmin = DEMO_IDENTITIES.find((i) => i.key === "superadmin")!;

  const a = await buildSchool({
    superAdmin,
    requester: p("a-admin"),
    name: `Lycée des Cèdres${suffix}`,
    requesterFunction: "Responsable des systèmes d'information",
    structure: STRUCTURE,
    disciplines: DISCIPLINES,
    axes: ["Ouverture culturelle", "Citoyenneté et vivre-ensemble", "Culture scientifique"],
    peObjectives: ["Développer l'autonomie et la coopération", "Renforcer la culture scientifique", "Valoriser les parcours des élèves"],
    rooms: ["Salle polyvalente", "Laboratoire de SVT", "CDI"],
    events: ["Semaine des sciences", "Fête de la musique"],
    competences: ["S'exprimer à l'oral et à l'écrit", "Coopérer et réaliser des projets", "Pratiquer une démarche scientifique", "Agir en citoyen responsable"],
    extraCurrencies: [{ code: "LBP", label: "Livre libanaise" }],
    members: [
      { profile: p("a-enseignant"), roles: ["enseignant"] },
      { profile: p("a-enseignante2"), roles: ["enseignant"] },
      { profile: p("a-direction"), roles: ["direction_cycle"], cycles: ["Collège", "Lycée"] },
      { profile: p("a-direction-primaire"), roles: ["direction_cycle"], cycles: ["Primaire"] },
      { profile: p("a-finance"), roles: ["finance"] },
      { profile: p("a-chef"), roles: ["chef_etablissement"] },
      { profile: p("a-adjoint"), roles: ["proviseur_adjoint"] },
      { profile: p("a-vie-scolaire"), roles: ["vie_scolaire"] },
      { profile: p("a-communication"), roles: ["communication"] },
    ],
  });
  await installDemoRulesA(a);

  const b = await buildSchool({
    superAdmin,
    requester: p("b-admin"),
    name: `Collège Les Oliviers${suffix}`,
    requesterFunction: "Chef d'établissement",
    structure: STRUCTURE.filter((s) => s.cycle === "Collège"),
    disciplines: DISCIPLINES,
    axes: ["Réussite de tous les élèves"],
    rooms: ["Amphithéâtre"],
    members: [
      { profile: p("b-enseignante"), roles: ["enseignant"] },
      { profile: p("b-direction"), roles: ["direction_cycle"] },
    ],
  });
  // L'administrateur de l'école B est aussi son chef d'établissement.
  await asActor(b.admin, async (db) => {
    const { updateMember } = await import("../services/members");
    await updateMember(db, b.admin, b.admin.memberId, {
      displayName: b.admin.displayName,
      roles: ["admin", "chef_etablissement"],
      cycleIds: [],
    });
    // L'école B a ses propres règles, indépendantes de celles de l'école A.
    await saveRule(db, b.admin, {
      name: "Toute sortie — deux visas",
      actionType: "sortie",
      cycleId: null,
      budgetMode: "indifferent",
      criterion: null,
      currency: null,
      amountMin: null,
      amountMax: null,
      steps: [
        { role: "direction_cycle", memberId: null, label: "Visa de la direction du cycle" },
        { role: "chef_etablissement", memberId: null, label: "Visa du chef d'établissement" },
      ],
    });
  });

  return { profiles, a, b };
}

/** Fiches d'exemple : une sortie déjà validée le 9 février 2027 dans chaque école. */
export async function addDemoProjects(world: DemoWorld): Promise<{ autreSortieA: string; sortieB: string }> {
  const { a, b, profiles } = world;
  const lea = await actorOf(profiles["a-enseignante2"], a.schoolId);
  const autreSortieA = await draftFiche(lea, {
    title: "Rencontre avec une autrice à la bibliothèque municipale",
    actionType: "sortie",
    nature: "culturelle",
    schoolYearId: a.yearId,
    objectifs: "Découvrir le métier d'écrivain et préparer des questions pour un échange avec une autrice.",
    classIds: [a.classes["4e B"]],
    headcount: 24,
    description: "Échange d'une heure avec une autrice jeunesse, à la bibliothèque municipale.",
    location: "Bibliothèque municipale",
    startDate: "2027-02-09",
    startTime: "10:00",
    endTime: "11:00",
    transport: "À pied, encadré par deux adultes",
    meetingPoint: "Hall d'entrée de l'établissement",
    budgetStatus: "gratuit",
  });
  await submitAs(lea, autreSortieA);
  await decideAs(await actorOf(profiles["a-chef"], a.schoolId), autreSortieA, "valider", "Accord.");

  const sarah = await actorOf(profiles["b-enseignante"], b.schoolId);
  const sortieB = await draftFiche(sarah, {
    title: "Rencontre avec une autrice à la bibliothèque municipale",
    actionType: "sortie",
    nature: "culturelle",
    schoolYearId: b.yearId,
    objectifs: "Découvrir le métier d'écrivain.",
    classIds: [b.classes["4e B"]],
    headcount: 22,
    description: "Échange d'une heure avec une autrice jeunesse.",
    location: "Bibliothèque municipale",
    startDate: "2027-02-09",
    startTime: "10:00",
    endTime: "11:00",
    transport: "À pied",
    meetingPoint: "Cour du collège",
    budgetStatus: "gratuit",
  });
  await submitAs(sarah, sortieB);
  return { autreSortieA, sortieB };
}

/**
 * Données du deuxième lot pour l'école A : périodes du calendrier, modèles de
 * tâches et une intervention validée qui perturbe des cours.
 */
export async function addLot2Demo(world: DemoWorld): Promise<{ atelier: string }> {
  const { a, profiles } = world;
  await asActor(a.admin, async (db) => {
    await savePeriod(db, a.admin, {
      label: "Examens blancs de terminale",
      kind: "bloquee",
      startDate: "2027-02-08",
      endDate: "2027-02-12",
      reason: "Aucune sortie ni intervention pour les terminales pendant les épreuves.",
      levelIds: [a.levels["Terminale"]],
    });
    await savePeriod(db, a.admin, {
      label: "Conseils de classe du deuxième trimestre",
      kind: "sensible",
      startDate: "2027-03-15",
      endDate: "2027-03-19",
      reason: "Les enseignants sont très sollicités : évitez si possible les actions qui mobilisent plusieurs collègues.",
    });
    await saveTaskTemplate(db, a.admin, { actionType: "sortie", title: "Réserver le transport", description: "Demander un devis puis confirmer la réservation.", daysBefore: 21 });
    await saveTaskTemplate(db, a.admin, { actionType: "sortie", title: "Transmettre la liste des accompagnateurs à la direction", daysBefore: 7, role: "direction_cycle" });
    await saveTaskTemplate(db, a.admin, { title: "Informer la vie scolaire des cours perturbés", daysBefore: 10, role: "vie_scolaire" });
  });

  const lea = await actorOf(profiles["a-enseignante2"], a.schoolId);
  const karim = await actorOf(profiles["a-enseignant"], a.schoolId);
  const atelier = await draftFiche(lea, {
    title: "Atelier théâtre-forum contre le harcèlement",
    actionType: "intervention",
    nature: "citoyenne",
    schoolYearId: a.yearId,
    objectifs: "Reconnaître une situation de harcèlement et savoir à qui s'adresser.",
    classIds: [a.classes["6e A"]],
    headcount: 26,
    description: "Deux heures d'atelier animées par une compagnie de théâtre, avec mises en situation.",
    intervenants: "Compagnie Les Voix Libres (deux comédiens)",
    roomId: a.items["salle:Salle polyvalente"],
    startDate: "2027-03-04",
    startTime: "10:00",
    endTime: "12:00",
    budgetStatus: "gratuit",
    perturbations: [
      {
        id: "7a1f0c52-3b7e-4a51-9d0e-5c2b6f1a0001",
        date: "2027-03-04", startTime: "10:00", endTime: "11:00",
        classId: a.classes["6e A"], teacherId: karim.memberId, teacherName: "", subject: "SVT",
        needsReplacement: false, note: "Le cours de la 6e A est remplacé par l'atelier.",
      },
      {
        id: "7a1f0c52-3b7e-4a51-9d0e-5c2b6f1a0002",
        date: "2027-03-04", startTime: "11:00", endTime: "12:00",
        classId: a.classes["5e A"], teacherId: lea.memberId, teacherName: "", subject: "Histoire-géographie",
        needsReplacement: true, note: "J'encadre l'atelier : la 5e A est sans enseignante sur ce créneau.",
      },
    ],
  });
  await submitAs(lea, atelier);
  await decideAs(await actorOf(profiles["a-direction"], a.schoolId), atelier, "valider", "Accord.");
  await asActor(lea, async (db) => {
    await createTask(db, lea, atelier, { title: "Confirmer l'horaire avec la compagnie", dueDate: "2027-02-18" });
    await createTask(db, lea, atelier, {
      title: "Préparer la salle polyvalente (chaises en cercle, sonorisation)",
      assigneeId: karim.memberId,
      validatorId: lea.memberId,
      dueDate: "2027-03-03",
    });
  });
  return { atelier };
}

/**
 * Données du troisième lot pour l'école A : une action réalisée portée par deux
 * enseignants, son bilan, deux médias (un autorisé, un privé) et une demande
 * adressée au service communication.
 */
export async function addLot3Demo(world: DemoWorld): Promise<{ littoral: string; requestId: string; publicMediaId: string; privateMediaId: string }> {
  const { a, profiles } = world;
  const karim = await actorOf(profiles["a-enseignant"], a.schoolId);
  const lea = await actorOf(profiles["a-enseignante2"], a.schoolId);
  const littoral = await draftFiche(karim, {
    title: "Nettoyage du littoral et tri des déchets",
    actionType: "sortie",
    nature: "citoyenne",
    schoolYearId: a.yearId,
    coorganizerIds: [lea.memberId],
    disciplineIds: [a.items["discipline:Sciences de la vie et de la Terre"], a.items["discipline:Histoire-géographie"]],
    axisIds: [a.items["axe:Citoyenneté et vivre-ensemble"]],
    odd: [12, 14],
    objectifs: "Observer les déchets présents sur une plage, les trier et comprendre leur effet sur la vie marine.",
    classIds: [a.classes["3e A"]],
    headcount: 27,
    description: "Matinée de ramassage et de tri sur la plage publique, suivie d'un relevé par catégorie de déchets.",
    location: "Plage publique",
    startDate: "2026-11-19",
    startTime: "08:00",
    endTime: "12:30",
    transport: "Départ en bus",
    meetingPoint: "Devant l'établissement",
    communication: "Un article pour le site de l'établissement, avec une photo du relevé (sans élève reconnaissable).",
    budgetStatus: "chiffre",
    budgetLines: [
      { label: "Transport en bus", amount: 150, currency: "USD", basis: "global", payer: "etablissement" },
      { label: "Gants et sacs de tri", amount: 5, currency: "USD", basis: "par_eleve", payer: "familles" },
    ],
  });
  await submitAs(karim, littoral);
  await validateFully(
    [
      await actorOf(profiles["a-direction"], a.schoolId),
      await actorOf(profiles["a-finance"], a.schoolId),
      await actorOf(profiles["a-chef"], a.schoolId),
    ],
    littoral,
  );
  const ids = await asActor(karim, async (db) => {
    await markRealized(db, karim, littoral);
    await saveReview(db, karim, littoral, {
      participants: 25,
      indicatorLabel: "Masse de déchets triés",
      indicatorTarget: "30 kg",
      indicatorResult: "41 kg",
      observations: "Les élèves ont été surpris par la part des plastiques à usage unique. Le relevé par catégorie a bien fonctionné en groupes de quatre.",
      improvements: "Prévoir des pinces de ramassage et une balance supplémentaire. Associer la classe de 4e l'an prochain.",
    });
    const publicMediaId = await addMedia(db, karim, littoral, {
      filename: "releve-des-dechets.png",
      data: demoPng([14, 116, 144]),
      kind: "photo",
      caption: "Tableau du relevé par catégorie de déchets (image fictive, aucun élève).",
    });
    const privateMediaId = await addMedia(db, karim, littoral, {
      filename: "groupe-sur-la-plage.png",
      data: demoPng([202, 138, 4]),
      kind: "photo",
      caption: "Photo de groupe (image fictive) : autorisations non vérifiées, reste privée.",
    });
    await setMediaRights(db, karim, littoral, publicMediaId, { channels: ["site", "lettre"], basis: "sans_eleve", confirmed: true });
    const requestId = await createRequest(db, karim, littoral, {
      title: "Article : les 3e A ont nettoyé le littoral",
      body: "Jeudi 19 novembre, les élèves de 3e A ont ramassé et trié 41 kg de déchets sur la plage publique, avec leurs professeurs de SVT et d'histoire-géographie. Le relevé montre une majorité de plastiques à usage unique.",
      channels: ["site", "lettre"],
      dueDate: "2027-01-15",
      mediaIds: [publicMediaId],
    });
    return { requestId, publicMediaId, privateMediaId };
  });
  return { littoral, ...ids };
}

/** Jeu complet pour la démonstration manuelle (sans effet s'il est déjà installé). */
export async function seedDemo(): Promise<"installe" | "deja_present"> {
  const already = await withDb({ system: true }, (db) =>
    db.maybeOne("select 1 from schools where name = 'Lycée des Cèdres' limit 1"),
  );
  if (already) return "deja_present";

  const world = await buildDemoWorld();
  await addDemoProjects(world);
  await addLot2Demo(world);
  await addLot3Demo(world);

  const karim = await actorOf(world.profiles["a-enseignant"], world.a.schoolId);
  await draftFiche(karim, {
    title: "Intervention d'une chercheuse en biologie marine",
    actionType: "intervention",
    nature: "pedagogique",
    schoolYearId: world.a.yearId,
    classIds: [world.a.classes["2de A"]],
    headcount: 28,
    startDate: "2027-03-16",
    startTime: "14:00",
    endTime: "15:00",
    roomId: world.a.items["salle:Laboratoire de SVT"],
  });

  // Une demande d'inscription en attente, pour montrer l'examen par le super-administrateur.
  const tarek = await signInAs(world.profiles["c-demandeur"]);
  await submitSchoolRequest(tarek.identity, {
    schoolName: "École du Littoral",
    contactEmail: world.profiles["c-demandeur"].email,
    contactPhone: "+961 9 000 000",
    address: "Adresse fictive",
    requesterFunction: "Directeur",
    timezone: "Asia/Beirut",
  });
  return "installe";
}
