// Lecture d'une fiche : valeurs affichables rubrique par rubrique. Partagé par
// l'écran de consultation et par les exports Word et PDF.

import { formatAmount, toCents, type BudgetSummary } from "./budget";
import { formatDateLong, formatPeriod, formatTime, isIsoDate } from "./dates";
import { effectiveEndDate, fieldApplies, fieldLabel, FORM_STEPS, type FicheData, type FicheField, type FormStepKey, type Perturbation } from "./fiche";
import { ACTION_TYPE_LABELS, BUDGET_STATUS_LABELS, COMMUNICATION_NEED_LABELS, FORMATION_LABELS, NATURE_LABELS, ODD } from "./referentiel";

export type FicheLabels = {
  /** Libellés des identifiants (classes, listes, personnes, années). */
  names: Record<string, string>;
  organizerName: string;
};

export const STEP_FIELDS: Record<Exclude<FormStepKey, "recapitulatif" | "budget">, FicheField[]> = {
  identification: ["title", "actionType", "nature", "schoolYearId", "eventId", "preparation", "coorganizerIds", "disciplineIds"],
  pourquoi: ["justification", "axisIds", "peObjectiveIds", "objectifs", "competenceIds", "competences", "pathIds", "odd"],
  "pour-qui": ["classIds", "groupes", "headcount", "accompanistIds", "accompagnateursExternes", "intervenants"],
  quoi: ["description", "startDate", "roomId", "location", "transport", "meetingPoint", "programme", "equipe", "reservations", "etapes", "hebergement", "documentsAttendus", "reunionParents", "reunionSupport"],
  moyens: ["materiel", "informatique", "locaux", "besoinsFinanciers", "communicationNeeds", "communication", "infoInterne", "pieces", "perturbations", "coursPerturbes", "remplacements", "formation", "indicateurs", "notesInternes"],
};

/** « mardi 9 février 2027, de 10 h à 11 h — 4e B — Mme Martin (histoire) — remplacement à prévoir » */
export function formatPerturbation(p: Perturbation, names: Record<string, string>): string {
  const when = p.date
    ? `${formatDateLong(p.date)}${p.startTime && p.endTime ? `, de ${formatTime(p.startTime)} à ${formatTime(p.endTime)}` : ""}`
    : "date à préciser";
  const teacher = (p.teacherId ? names[p.teacherId] : "") || p.teacherName.trim();
  const parts = [when];
  if (p.classId && names[p.classId]) parts.push(names[p.classId]);
  if (teacher || p.subject.trim()) parts.push([teacher, p.subject.trim() ? `(${p.subject.trim()})` : ""].filter(Boolean).join(" "));
  parts.push(p.needsReplacement ? "remplacement à prévoir" : "sans remplacement demandé");
  if (p.note.trim()) parts.push(p.note.trim());
  return parts.join(" — ");
}

/** « Date à confirmer — période envisagée : courant janvier » */
export function datePendingText(f: Pick<FicheData, "datePendingNote">): string {
  const note = f.datePendingNote.trim();
  return `Date à confirmer${note ? ` — période envisagée : ${note}` : ""}`;
}

export function displayField(field: FicheField, f: FicheData, labels: FicheLabels): string {
  const names = (ids: string[]) => ids.map((id) => labels.names[id] ?? "(élément retiré)").join(", ");
  switch (field) {
    case "actionType":
      return f.actionType ? ACTION_TYPE_LABELS[f.actionType] : "";
    case "nature":
      return f.nature ? (f.nature === "autre" && f.natureAutre ? `Autre : ${f.natureAutre}` : NATURE_LABELS[f.nature]) : "";
    case "schoolYearId":
      return f.schoolYearId ? (labels.names[f.schoolYearId] ?? "") : "";
    case "roomId":
      return f.roomId ? (labels.names[f.roomId] ?? "") : "";
    case "eventId":
      return f.eventId ? (labels.names[f.eventId] ?? "(événement retiré)") : "";
    case "preparation":
      return isIsoDate(f.preparation) ? formatDateLong(f.preparation) : f.preparation;
    case "communicationNeeds":
      return f.communicationNeeds.map((n) => COMMUNICATION_NEED_LABELS[n]).join(", ");
    case "coorganizerIds":
    case "disciplineIds":
    case "axisIds":
    case "peObjectiveIds":
    case "pathIds":
    case "competenceIds":
    case "classIds":
    case "accompanistIds":
      return names(f[field]);
    case "odd":
      return f.odd.map((n) => `${n}. ${ODD.find((o) => o.n === n)?.label ?? ""}`).join("\n");
    case "headcount":
      return f.headcount !== null ? `${f.headcount} élèves` : "";
    case "startDate":
      return f.datePending ? datePendingText(f) : formatPeriod(f.startDate, effectiveEndDate(f), f.startTime, f.endTime);
    case "reunionParents":
      return f.reunionParents === "oui" ? `Oui${f.reunionDate ? `, le ${formatDateLong(f.reunionDate)}` : ""}` : f.reunionParents === "non" ? "Non" : "";
    case "formation":
      return f.formation === "aucune" ? "" : `${FORMATION_LABELS[f.formation]}${f.formationDetail ? ` — ${f.formationDetail}` : ""}`;
    case "perturbations":
      return (f.perturbations ?? []).map((p) => formatPerturbation(p, labels.names)).join("\n");
    default: {
      const value = f[field];
      return typeof value === "string" ? value : "";
    }
  }
}

export function fieldTitle(field: FicheField, f: FicheData): string {
  return field === "startDate" ? "Date et horaires" : fieldLabel(field, f.actionType);
}

export type FicheSection = { key: FormStepKey; label: string; items: { field: FicheField; label: string; value: string }[] };

/** Rubriques de la fiche, champs sans objet exclus. */
export function ficheSections(f: FicheData, labels: FicheLabels, options: { internalNotes?: boolean } = {}): FicheSection[] {
  const sections: FicheSection[] = [];
  for (const step of FORM_STEPS) {
    if (step.key === "recapitulatif" || step.key === "budget") continue;
    const fields = STEP_FIELDS[step.key].filter(
      (field) => fieldApplies(field, f.actionType) && (field !== "notesInternes" || options.internalNotes !== false),
    );
    sections.push({
      key: step.key,
      label: step.label,
      items: fields.map((field) => ({ field, label: fieldTitle(field, f), value: displayField(field, f, labels) })),
    });
  }
  return sections;
}

/** Budget exprimé par l'organisateur, en lignes de texte. */
export function budgetLinesText(f: FicheData, budget: BudgetSummary): { status: string; lines: string[]; totals: string[] } {
  if (f.budgetStatus !== "chiffre") return { status: BUDGET_STATUS_LABELS[f.budgetStatus], lines: [], totals: [] };
  return {
    status: BUDGET_STATUS_LABELS[f.budgetStatus],
    lines: f.budgetLines.map(
      (line) =>
        `${line.label} : ${line.amount !== null && line.currency ? formatAmount(toCents(line.amount), line.currency) : "—"}${line.basis === "par_eleve" ? " par élève" : ""} — ${line.payer === "familles" ? "familles" : "établissement"}`,
    ),
    totals: budget.totals.map(
      (t) =>
        `Total ${t.currency} : ${formatAmount(t.totalCents, t.currency)} (établissement ${formatAmount(t.schoolCents, t.currency)}, familles ${formatAmount(t.familiesCents, t.currency)}${t.familyPerStudentCents > 0 ? `, soit ${formatAmount(t.familyPerStudentCents, t.currency)} par élève` : ""})`,
    ),
  };
}
