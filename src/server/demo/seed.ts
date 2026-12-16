// Jeu de données fictives : deux écoles, des comptes distincts, quelques fiches.

import { withDb } from "../db";
import type { VerifiedProfile } from "../auth/identity";
import { submitSchoolRequest } from "../services/schools";
import { asActor } from "../actor";
import { saveRule } from "../services/workflow-config";
import {
  actorOf,
  buildSchool,
  decideAs,
  draftFiche,
  installDemoRulesA,
  signInAs,
  submitAs,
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
    rooms: ["Salle polyvalente", "Laboratoire de SVT", "CDI"],
    extraCurrencies: [{ code: "LBP", label: "Livre libanaise" }],
    members: [
      { profile: p("a-enseignant"), roles: ["enseignant"] },
      { profile: p("a-enseignante2"), roles: ["enseignant"] },
      { profile: p("a-direction"), roles: ["direction_cycle"], cycles: ["Collège", "Lycée"] },
      { profile: p("a-direction-primaire"), roles: ["direction_cycle"], cycles: ["Primaire"] },
      { profile: p("a-finance"), roles: ["finance"] },
      { profile: p("a-chef"), roles: ["chef_etablissement"] },
      { profile: p("a-vie-scolaire"), roles: ["vie_scolaire"] },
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

/** Jeu complet pour la démonstration manuelle (sans effet s'il est déjà installé). */
export async function seedDemo(): Promise<"installe" | "deja_present"> {
  const already = await withDb({ system: true }, (db) =>
    db.maybeOne("select 1 from schools where name = 'Lycée des Cèdres' limit 1"),
  );
  if (already) return "deja_present";

  const world = await buildDemoWorld();
  await addDemoProjects(world);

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
