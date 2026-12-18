// Structure de la fiche action, champs propres à chaque type, contrôle de complétude.

import { z } from "zod";
import type { BudgetLineInput, BudgetSummary } from "./budget";
import { isIsoDate, normalizeTime } from "./dates";
import {
  ACTION_TYPES,
  BUDGET_STATUSES,
  COMMUNICATION_NEEDS,
  type CommunicationNeed,
  FORMATIONS,
  NATURES,
  type ActionType,
  type BudgetStatus,
  type Formation,
  type Nature,
} from "./referentiel";

/**
 * Cours perturbé par l'action : utile à la vie scolaire. « id » identifie la
 * ligne d'un enregistrement à l'autre.
 */
export type Perturbation = {
  id: string;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  classId: string | null;
  /** Enseignant dont le cours est perturbé : membre de l'établissement… */
  teacherId: string | null;
  /** … ou nom saisi librement. */
  teacherName: string;
  subject: string;
  needsReplacement: boolean;
  note: string;
};

export type FicheData = {
  // Identification
  title: string;
  actionType: ActionType | null;
  nature: Nature | null;
  natureAutre: string;
  schoolYearId: string | null;
  /** Événement de l'établissement auquel l'action se rattache (liste paramétrée). */
  eventId: string | null;
  /** Date à laquelle la fiche est préparée (AAAA-MM-JJ ; texte libre dans les fiches anciennes). */
  preparation: string;
  coorganizerIds: string[];
  disciplineIds: string[];
  // Pourquoi ?
  justification: string;
  axisIds: string[];
  /** Objectifs du projet d'établissement visés par l'action. */
  peObjectiveIds: string[];
  pathIds: string[];
  odd: number[];
  objectifs: string;
  competenceIds: string[];
  competences: string;
  indicateurs: string;
  // Pour qui ?
  classIds: string[];
  groupes: string;
  headcount: number | null;
  accompanistIds: string[];
  accompagnateursExternes: string;
  intervenants: string;
  // Quoi, où et quand ?
  description: string;
  location: string;
  roomId: string | null;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  /** La date n'est pas encore connue : dépôt pour validation de principe. */
  datePending: boolean;
  /** Période envisagée, tant que la date n'est pas fixée. */
  datePendingNote: string;
  programme: string;
  // Champs propres au type d'action
  equipe: string;
  reservations: string;
  transport: string;
  meetingPoint: string;
  etapes: string;
  hebergement: string;
  documentsAttendus: string;
  reunionParents: "" | "oui" | "non";
  reunionDate: string | null;
  reunionSupport: string;
  // Moyens
  materiel: string;
  informatique: string;
  locaux: string;
  besoinsFinanciers: string;
  pieces: string;
  communicationNeeds: CommunicationNeed[];
  communication: string;
  /** Éléments à faire figurer dans la note d'information interne aux équipes. */
  infoInterne: string;
  coursPerturbes: string;
  perturbations: Perturbation[];
  remplacements: string;
  formation: Formation;
  formationDetail: string;
  // Budget (besoins exprimés par l'organisateur)
  budgetStatus: BudgetStatus;
  budgetLines: BudgetLineInput[];
  // Notes internes : jamais reprises dans les documents destinés aux familles.
  notesInternes: string;
};

export function emptyFiche(): FicheData {
  return {
    title: "",
    actionType: null,
    nature: null,
    natureAutre: "",
    schoolYearId: null,
    eventId: null,
    preparation: "",
    coorganizerIds: [],
    disciplineIds: [],
    justification: "",
    axisIds: [],
    peObjectiveIds: [],
    pathIds: [],
    odd: [],
    objectifs: "",
    competenceIds: [],
    competences: "",
    indicateurs: "",
    classIds: [],
    groupes: "",
    headcount: null,
    accompanistIds: [],
    accompagnateursExternes: "",
    intervenants: "",
    description: "",
    location: "",
    roomId: null,
    startDate: null,
    endDate: null,
    startTime: null,
    endTime: null,
    datePending: false,
    datePendingNote: "",
    programme: "",
    equipe: "",
    reservations: "",
    transport: "",
    meetingPoint: "",
    etapes: "",
    hebergement: "",
    documentsAttendus: "",
    reunionParents: "",
    reunionDate: null,
    reunionSupport: "",
    materiel: "",
    informatique: "",
    locaux: "",
    besoinsFinanciers: "",
    pieces: "",
    communicationNeeds: [],
    communication: "",
    infoInterne: "",
    coursPerturbes: "",
    perturbations: [],
    remplacements: "",
    formation: "aucune",
    formationDetail: "",
    budgetStatus: "non_renseigne",
    budgetLines: [],
    notesInternes: "",
  };
}

// ── Validation de la saisie (tolérante : un brouillon peut être incomplet) ────

const text = (max: number) => z.string().max(max).default("");
const uuid = z.uuid();
const isoDate = z
  .string()
  .nullable()
  .transform((v) => (v && isIsoDate(v) ? v : null));
const time = z
  .string()
  .nullable()
  .transform((v) => normalizeTime(v));

export const budgetLineSchema = z.object({
  label: z.string().max(200).default(""),
  amount: z
    .number()
    .nullable()
    .transform((v) => (v === null || !Number.isFinite(v) || v < 0 ? null : Math.round(v * 100) / 100)),
  currency: z.string().max(3).default(""),
  basis: z.enum(["global", "par_eleve"]).default("global"),
  payer: z.enum(["etablissement", "familles"]).default("etablissement"),
});

export const perturbationSchema = z.object({
  id: uuid,
  date: isoDate.default(null),
  startTime: time.default(null),
  endTime: time.default(null),
  classId: uuid.nullable().default(null),
  teacherId: uuid.nullable().default(null),
  teacherName: z.string().max(200).default(""),
  subject: z.string().max(200).default(""),
  needsReplacement: z.boolean().default(false),
  note: z.string().max(1000).default(""),
});

export const ficheSchema = z.object({
  title: z.string().max(200).default(""),
  actionType: z.enum(ACTION_TYPES).nullable().default(null),
  nature: z.enum(NATURES).nullable().default(null),
  natureAutre: text(200),
  schoolYearId: uuid.nullable().default(null),
  eventId: uuid.nullable().default(null),
  preparation: text(500),
  coorganizerIds: z.array(uuid).max(30).default([]),
  disciplineIds: z.array(uuid).max(30).default([]),
  justification: text(5000),
  axisIds: z.array(uuid).max(30).default([]),
  peObjectiveIds: z.array(uuid).max(30).default([]),
  pathIds: z.array(uuid).max(30).default([]),
  odd: z.array(z.number().int().min(1).max(17)).max(17).default([]),
  objectifs: text(5000),
  competenceIds: z.array(uuid).max(40).default([]),
  competences: text(5000),
  indicateurs: text(5000),
  classIds: z.array(uuid).max(100).default([]),
  groupes: text(1000),
  headcount: z
    .number()
    .nullable()
    .default(null)
    .transform((v) => (v === null || !Number.isFinite(v) || v < 0 ? null : Math.min(Math.round(v), 100000))),
  accompanistIds: z.array(uuid).max(50).default([]),
  accompagnateursExternes: text(2000),
  intervenants: text(2000),
  description: text(10000),
  location: text(500),
  roomId: uuid.nullable().default(null),
  startDate: isoDate.default(null),
  endDate: isoDate.default(null),
  startTime: time.default(null),
  endTime: time.default(null),
  datePending: z.boolean().default(false),
  datePendingNote: text(300),
  programme: text(20000),
  equipe: text(5000),
  reservations: text(5000),
  transport: text(2000),
  meetingPoint: text(1000),
  etapes: text(20000),
  hebergement: text(5000),
  documentsAttendus: text(5000),
  reunionParents: z.enum(["", "oui", "non"]).default(""),
  reunionDate: isoDate.default(null),
  reunionSupport: text(2000),
  materiel: text(5000),
  informatique: text(5000),
  locaux: text(5000),
  besoinsFinanciers: text(5000),
  pieces: text(5000),
  communicationNeeds: z.array(z.enum(COMMUNICATION_NEEDS)).max(COMMUNICATION_NEEDS.length).default([]),
  communication: text(5000),
  infoInterne: text(5000),
  coursPerturbes: text(5000),
  perturbations: z.array(perturbationSchema).max(60).default([]),
  remplacements: text(5000),
  formation: z.enum(FORMATIONS).default("aucune"),
  formationDetail: text(2000),
  budgetStatus: z.enum(BUDGET_STATUSES).default("non_renseigne"),
  budgetLines: z.array(budgetLineSchema).max(60).default([]),
  notesInternes: text(5000),
});

// ── Champs propres au type d'action ──────────────────────────────────────────

export type FicheField = keyof FicheData;

/** Champs affichés uniquement pour certains types. Les autres valent pour tous. */
export const FIELD_TYPES: Partial<Record<FicheField, ActionType[]>> = {
  roomId: ["intervention", "evenement"],
  endDate: ["evenement", "voyage"],
  equipe: ["evenement"],
  reservations: ["evenement"],
  transport: ["sortie", "voyage"],
  meetingPoint: ["sortie", "voyage"],
  etapes: ["voyage"],
  hebergement: ["voyage"],
  documentsAttendus: ["voyage"],
  reunionParents: ["voyage"],
  reunionDate: ["voyage"],
  reunionSupport: ["voyage"],
};

export function fieldApplies(field: FicheField, type: ActionType | null): boolean {
  const types = FIELD_TYPES[field];
  if (!types) return true;
  return type !== null && types.includes(type);
}

/** Libellés qui changent selon le type d'action. */
export function fieldLabel(field: FicheField, type: ActionType | null): string {
  switch (field) {
    case "location":
      if (type === "sortie" || type === "voyage") return "Destination";
      if (type === "intervention") return "Lieu (si hors salle réservée)";
      return "Lieu";
    case "startTime":
      return type === "sortie" || type === "voyage" ? "Heure de départ" : "Heure de début";
    case "endTime":
      return type === "sortie" || type === "voyage" ? "Heure de retour" : "Heure de fin";
    case "startDate":
      return type === "voyage" ? "Date de départ" : type === "evenement" ? "Date de début" : "Date";
    case "endDate":
      return type === "voyage" ? "Date de retour" : "Date de fin (si plusieurs jours)";
    case "intervenants":
      return "Intervenants extérieurs éventuels";
    case "transport":
      return type === "voyage" ? "Transports" : "Transport";
    default:
      return FIELD_LABELS[field] ?? field;
  }
}

export const FIELD_LABELS: Partial<Record<FicheField, string>> = {
  title: "Intitulé",
  actionType: "Type d'action",
  nature: "Nature de l'action",
  schoolYearId: "Année scolaire",
  eventId: "Événement de l'établissement",
  preparation: "Date de préparation de la fiche",
  datePending: "Date à confirmer",
  datePendingNote: "Période envisagée",
  coorganizerIds: "Coorganisateurs",
  disciplineIds: "Disciplines",
  justification: "Pourquoi cette action ?",
  axisIds: "Axes du projet d'établissement (PE)",
  peObjectiveIds: "Objectifs visés du projet d'établissement (PE)",
  pathIds: "Parcours visés",
  odd: "Objectifs de développement durable (ODD)",
  objectifs: "Objectifs de l'action",
  competenceIds: "Compétences travaillées",
  competences: "Compétences travaillées (précisions)",
  indicateurs: "Critères d'évaluation",
  classIds: "Classes",
  groupes: "Groupes ou précisions",
  headcount: "Effectif prévisionnel",
  accompanistIds: "Accompagnateurs (personnel)",
  accompagnateursExternes: "Autres accompagnateurs",
  description: "Descriptif",
  roomId: "Salle réservée",
  programme: "Programme",
  equipe: "Répartition des rôles dans l'équipe",
  reservations: "Réservations à prévoir",
  meetingPoint: "Lieu de rendez-vous",
  etapes: "Étapes jour par jour",
  hebergement: "Hébergement",
  documentsAttendus: "Documents attendus",
  reunionParents: "Réunion des parents",
  reunionDate: "Date de la réunion des parents",
  reunionSupport: "Support de la réunion",
  materiel: "Matériels",
  informatique: "Besoins en informatique",
  locaux: "Locaux",
  besoinsFinanciers: "Moyens financiers nécessaires",
  pieces: "Pièces utiles",
  communicationNeeds: "Besoins de communication",
  communication: "Besoins de communication (précisions)",
  infoInterne: "Éléments pour la note d'information interne",
  coursPerturbes: "Cours perturbés (précisions)",
  perturbations: "Cours perturbés",
  remplacements: "Remplacements à prévoir",
  formation: "Formation liée au projet",
  formationDetail: "Précisions sur la formation",
  budgetStatus: "Budget",
  budgetLines: "Lignes de budget",
  notesInternes: "Remarques internes",
};

// ── Étapes du formulaire ─────────────────────────────────────────────────────

export const FORM_STEPS = [
  { key: "identification", label: "Identification" },
  { key: "pourquoi", label: "Pourquoi ?" },
  { key: "pour-qui", label: "Pour qui ?" },
  { key: "quoi", label: "Quoi ? Comment ? Où ? Quand ?" },
  { key: "moyens", label: "Moyens" },
  { key: "budget", label: "Budget" },
  { key: "recapitulatif", label: "Récapitulatif" },
] as const;
export type FormStepKey = (typeof FORM_STEPS)[number]["key"];

// ── Contrôle de complétude avant dépôt ───────────────────────────────────────

export type Missing = {
  field: FicheField;
  step: FormStepKey;
  message: string;
};

const blank = (v: string | null | undefined) => !v || v.trim() === "";

export function checkCompleteness(f: FicheData, budget: BudgetSummary): Missing[] {
  const missing: Missing[] = [];
  const add = (field: FicheField, step: FormStepKey, message: string) => missing.push({ field, step, message });
  const type = f.actionType;

  if (blank(f.title)) add("title", "identification", "Indiquez l'intitulé de l'action.");
  if (!type) add("actionType", "identification", "Choisissez le type d'action.");
  if (!f.schoolYearId) add("schoolYearId", "identification", "Choisissez l'année scolaire.");

  if (blank(f.objectifs)) add("objectifs", "pourquoi", "Précisez les objectifs de l'action.");

  if (f.classIds.length === 0 && blank(f.groupes)) {
    add("classIds", "pour-qui", "Indiquez les classes ou les groupes concernés.");
  }
  if (f.headcount === null || f.headcount <= 0) {
    add("headcount", "pour-qui", "Indiquez l'effectif prévisionnel.");
  }

  if (blank(f.description)) add("description", "quoi", "Rédigez le descriptif de l'action.");
  // Date non encore connue : la fiche peut être déposée pour une validation de
  // principe, à condition de dire quelle période est envisagée.
  const pending = f.datePending;
  if (pending && blank(f.datePendingNote)) {
    add("datePendingNote", "quoi", "Indiquez la période envisagée (par exemple « courant janvier »).");
  }
  if (pending && f.startDate) {
    add("datePending", "quoi", "Une date est saisie : décochez « Date non encore connue », ou effacez la date.");
  }
  if (!pending && !f.startDate) add("startDate", "quoi", `Indiquez la ${fieldLabel("startDate", type).toLowerCase()}, ou cochez « Date non encore connue ».`);

  const endDate = fieldApplies("endDate", type) ? f.endDate : null;
  if (!pending && type === "voyage" && !f.endDate) add("endDate", "quoi", "Indiquez la date de retour du voyage.");
  if (f.startDate && endDate && endDate < f.startDate) {
    add("endDate", "quoi", "La date de fin précède la date de début.");
  }
  if (!pending && type && type !== "voyage") {
    if (!f.startTime) add("startTime", "quoi", `Indiquez l'${fieldLabel("startTime", type).toLowerCase()}.`);
    if (!f.endTime) add("endTime", "quoi", `Indiquez l'${fieldLabel("endTime", type).toLowerCase()}.`);
  }
  const sameDay = !endDate || endDate === f.startDate;
  if (sameDay && f.startTime && f.endTime && f.endTime <= f.startTime) {
    add("endTime", "quoi", "L'heure de fin doit être postérieure à l'heure de début.");
  }

  if (type === "intervention" || type === "evenement") {
    if (!f.roomId && blank(f.location)) {
      add("location", "quoi", "Indiquez la salle réservée ou le lieu.");
    }
  } else if (blank(f.location)) {
    add("location", "quoi", `Indiquez ${type === "sortie" || type === "voyage" ? "la destination" : "le lieu"}.`);
  }

  if (type === "sortie" || type === "voyage") {
    if (blank(f.transport)) add("transport", "quoi", "Précisez le transport.");
    if (blank(f.meetingPoint)) add("meetingPoint", "quoi", "Précisez le lieu de rendez-vous.");
  }
  if (type === "voyage") {
    if (blank(f.etapes)) add("etapes", "quoi", "Décrivez les étapes jour par jour.");
    if (blank(f.hebergement)) add("hebergement", "quoi", "Précisez l'hébergement.");
    if (f.reunionParents === "") {
      add("reunionParents", "quoi", "Indiquez si une réunion des parents est prévue.");
    }
  }

  f.perturbations.forEach((p, i) => {
    if (!p.date || !p.startTime || !p.endTime) {
      add("perturbations", "moyens", `Cours perturbé n° ${i + 1} : indiquez la date et les heures de début et de fin.`);
    } else if (p.endTime <= p.startTime) {
      add("perturbations", "moyens", `Cours perturbé n° ${i + 1} : l'heure de fin doit suivre l'heure de début.`);
    }
  });

  if (f.budgetStatus === "non_renseigne") {
    add(
      "budgetStatus",
      "budget",
      "Indiquez si l'action est gratuite, chiffrée ou si son montant n'est pas encore connu.",
    );
  }
  if (f.budgetStatus === "chiffre") {
    if (f.budgetLines.length === 0) {
      add("budgetLines", "budget", "Ajoutez au moins une ligne de budget, ou déclarez l'action gratuite.");
    }
    f.budgetLines.forEach((line, i) => {
      if (blank(line.label) || line.amount === null || blank(line.currency)) {
        add("budgetLines", "budget", `Ligne de budget n° ${i + 1} : libellé, montant et devise sont requis.`);
      }
    });
    if (budget.incomplete) {
      add("headcount", "pour-qui", "Un montant « par élève » nécessite l'effectif prévisionnel pour calculer le total.");
    }
  }

  return missing;
}

/** Avertissements non bloquants affichés dans le récapitulatif. */
export function completenessWarnings(f: FicheData): string[] {
  const warnings: string[] = [];
  if (f.datePending) {
    warnings.push(
      "La date n'est pas encore connue : la fiche sera examinée pour une validation de principe. Une fois la date fixée, ouvrez une révision pour la saisir : la fiche repassera par le circuit de validation.",
    );
  }
  if (f.budgetStatus === "inconnu") {
    warnings.push(
      "Le montant n'est pas encore connu : le dossier pourra être soumis à un examen explicite au lieu d'un circuit automatique.",
    );
  }
  return warnings;
}

// ── Faits déterminants ───────────────────────────────────────────────────────

/** Jour de fin effectif (un seul jour si la date de fin ne s'applique pas). */
export function effectiveEndDate(f: Pick<FicheData, "actionType" | "startDate" | "endDate">): string | null {
  if (!f.startDate) return null;
  if (!fieldApplies("endDate", f.actionType)) return f.startDate;
  return f.endDate && f.endDate >= f.startDate ? f.endDate : f.startDate;
}

/**
 * Empreinte des éléments dont le changement impose de recalculer le circuit :
 * type, dates et horaires, public, coût.
 */
export function circuitFingerprint(f: FicheData, budget: BudgetSummary): string {
  return JSON.stringify({
    type: f.actionType,
    start: f.startDate,
    end: effectiveEndDate(f),
    startTime: f.startTime,
    endTime: f.endTime,
    classes: [...f.classIds].sort(),
    groupes: f.groupes.trim(),
    headcount: f.headcount,
    budgetStatus: f.budgetStatus,
    totals: budget.totals.map((t) => [t.currency, t.schoolCents, t.familiesCents]),
  });
}

/** Identifie le contenu d'un cours perturbé : s'il change, la vie scolaire doit le retraiter. */
export function perturbationSignature(p: Perturbation): string {
  return JSON.stringify([p.date, p.startTime, p.endTime, p.classId, p.teacherId, p.teacherName.trim(), p.subject.trim(), p.needsReplacement]);
}
