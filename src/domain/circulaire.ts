// Circulaire aux parents : données transmises (minimisées) et gabarit local sans IA.

import type { BudgetSummary } from "./budget";
import { formatAmount } from "./budget";
import { formatDateLong, formatPeriod, formatTime } from "./dates";
import { effectiveEndDate, fieldApplies, type FicheData } from "./fiche";
import { ACTION_TYPE_LABELS } from "./referentiel";

export const A_COMPLETER = "[à compléter]";

/**
 * Seules ces informations servent à rédiger un document destiné aux familles.
 * Volontairement absents : notes internes, visas, détail du budget, part de
 * l'établissement, noms d'élèves.
 */
export type CirculaireFacts = {
  schoolName: string;
  title: string;
  typeLabel: string;
  classes: string[];
  groupes: string;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  location: string;
  transport: string | null;
  meetingPoint: string | null;
  programme: string;
  objectifs: string;
  /** Contribution demandée aux familles, déjà formulée. */
  familyContribution: string;
  organizerName: string;
};

export function familyContributionText(budgetStatus: FicheData["budgetStatus"], budget: BudgetSummary): string {
  if (budgetStatus === "gratuit") return "Aucune participation financière n'est demandée aux familles.";
  if (budgetStatus !== "chiffre" || budget.incomplete) return A_COMPLETER;
  const parts: string[] = [];
  for (const t of budget.totals) {
    if (t.familyPerStudentCents > 0) parts.push(`${formatAmount(t.familyPerStudentCents, t.currency)} par élève`);
    if (t.familyGlobalCents > 0) {
      parts.push(`${formatAmount(t.familyGlobalCents, t.currency)} au total pour l'ensemble des familles`);
    }
  }
  if (parts.length === 0) return "Aucune participation financière n'est demandée aux familles.";
  return parts.join(" et ");
}

export function buildCirculaireFacts(input: {
  schoolName: string;
  fiche: FicheData;
  budget: BudgetSummary;
  classNames: string[];
  roomLabel: string | null;
  organizerName: string;
}): CirculaireFacts {
  const f = input.fiche;
  const type = f.actionType;
  const location = [input.roomLabel, f.location.trim()].filter(Boolean).join(" — ");
  return {
    schoolName: input.schoolName,
    title: f.title.trim(),
    typeLabel: type ? ACTION_TYPE_LABELS[type] : "",
    classes: input.classNames,
    groupes: f.groupes.trim(),
    startDate: f.startDate,
    endDate: effectiveEndDate(f),
    startTime: f.startTime,
    endTime: f.endTime,
    location,
    transport: fieldApplies("transport", type) ? f.transport.trim() : null,
    meetingPoint: fieldApplies("meetingPoint", type) ? f.meetingPoint.trim() : null,
    programme: f.programme.trim(),
    objectifs: f.objectifs.trim(),
    familyContribution: familyContributionText(f.budgetStatus, input.budget),
    organizerName: input.organizerName,
  };
}

/** Empreinte des données reprises dans les documents : sert à marquer « À revérifier ». */
export function factsFingerprint(facts: CirculaireFacts): string {
  return JSON.stringify([
    facts.title,
    facts.classes,
    facts.groupes,
    facts.startDate,
    facts.endDate,
    facts.startTime,
    facts.endTime,
    facts.location,
    facts.transport,
    facts.meetingPoint,
    facts.familyContribution,
  ]);
}

const orBlank = (value: string | null | undefined) => (value && value.trim() !== "" ? value.trim() : A_COMPLETER);

function publicText(facts: CirculaireFacts): string {
  const parts = [...facts.classes];
  if (facts.groupes) parts.push(facts.groupes);
  if (parts.length === 0) return A_COMPLETER;
  if (facts.classes.length === 1 && !facts.groupes) return `la classe de ${facts.classes[0]}`;
  return `les classes ou groupes suivants : ${parts.join(", ")}`;
}

/** Gabarit local : aucune donnée ne quitte l'application. */
export function renderCirculaireTemplate(facts: CirculaireFacts): string {
  const period = facts.startDate
    ? formatPeriod(facts.startDate, facts.endDate, facts.startTime, facts.endTime)
    : A_COMPLETER;
  const lines: string[] = [];
  lines.push(facts.schoolName);
  lines.push("");
  lines.push("CIRCULAIRE AUX PARENTS");
  lines.push(`Objet : ${orBlank(facts.title)}`);
  lines.push("");
  lines.push("Madame, Monsieur,");
  lines.push("");
  lines.push(
    `Nous avons le plaisir de vous informer que ${publicText(facts)} participera à l'action suivante : « ${orBlank(facts.title)} »${facts.typeLabel ? ` (${facts.typeLabel.toLowerCase()})` : ""}.`,
  );
  lines.push("");
  lines.push(`Date : ${period}`);
  if (facts.startDate && !(facts.startTime && facts.endTime) && (!facts.endDate || facts.endDate === facts.startDate)) {
    lines.push(`Horaires : ${facts.startTime ? `à partir de ${formatTime(facts.startTime)}` : A_COMPLETER}`);
  }
  lines.push(`Lieu : ${orBlank(facts.location)}`);
  if (facts.transport !== null) lines.push(`Transport : ${orBlank(facts.transport)}`);
  if (facts.meetingPoint !== null) lines.push(`Lieu de rendez-vous : ${orBlank(facts.meetingPoint)}`);
  lines.push(`Participation des familles : ${facts.familyContribution}`);
  lines.push("");
  if (facts.objectifs) {
    lines.push("Objectifs de l'action :");
    lines.push(facts.objectifs);
    lines.push("");
  }
  if (facts.programme) {
    lines.push("Programme :");
    lines.push(facts.programme);
    lines.push("");
  }
  lines.push(
    "Nous vous remercions de bien vouloir compléter le coupon ci-dessous et de le remettre au professeur responsable.",
  );
  lines.push("");
  lines.push("Nous vous prions d'agréer, Madame, Monsieur, l'expression de nos salutations distinguées.");
  lines.push("");
  lines.push(orBlank(facts.organizerName));
  lines.push("");
  lines.push("— — — — — — — — — — — — — — — — — — — — — — — — — — — — —");
  lines.push("COUPON-RÉPONSE");
  lines.push("Je soussigné(e) ……………………………………, responsable de l'élève ……………………………………,");
  lines.push(
    `classe de ……………, autorise mon enfant à participer à « ${orBlank(facts.title)} »${facts.startDate ? ` le ${formatDateLong(facts.startDate)}` : ""}.`,
  );
  lines.push("Date et signature :");
  return lines.join("\n");
}
