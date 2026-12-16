import { formatAmount, toCents, type BudgetSummary } from "@/domain/budget";
import { formatDateLong, formatPeriod } from "@/domain/dates";
import { effectiveEndDate, fieldApplies, fieldLabel, FORM_STEPS, type FicheData, type FicheField, type FormStepKey } from "@/domain/fiche";
import { ACTION_TYPE_LABELS, BUDGET_STATUS_LABELS, FORMATION_LABELS, NATURE_LABELS, ODD } from "@/domain/referentiel";

export type FicheLabels = {
  /** Libellés des identifiants (classes, listes, personnes, années). */
  names: Record<string, string>;
  organizerName: string;
};

const STEP_FIELDS: Record<Exclude<FormStepKey, "recapitulatif" | "budget">, FicheField[]> = {
  identification: ["title", "actionType", "nature", "schoolYearId", "preparation", "coorganizerIds", "disciplineIds"],
  pourquoi: ["justification", "objectifs", "competences", "indicateurs", "axisIds", "pathIds", "odd"],
  "pour-qui": ["classIds", "groupes", "headcount", "accompanistIds", "accompagnateursExternes", "intervenants"],
  quoi: ["description", "startDate", "roomId", "location", "transport", "meetingPoint", "programme", "equipe", "reservations", "etapes", "hebergement", "documentsAttendus", "reunionParents", "reunionSupport"],
  moyens: ["materiel", "informatique", "locaux", "besoinsFinanciers", "communication", "pieces", "coursPerturbes", "remplacements", "formation", "notesInternes"],
};

function display(field: FicheField, f: FicheData, labels: FicheLabels): string {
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
    case "coorganizerIds":
    case "disciplineIds":
    case "axisIds":
    case "pathIds":
    case "classIds":
    case "accompanistIds":
      return names(f[field]);
    case "odd":
      return f.odd.map((n) => `${n}. ${ODD.find((o) => o.n === n)?.label ?? ""}`).join("\n");
    case "headcount":
      return f.headcount !== null ? `${f.headcount} élèves` : "";
    case "startDate":
      return formatPeriod(f.startDate, effectiveEndDate(f), f.startTime, f.endTime);
    case "reunionParents":
      return f.reunionParents === "oui" ? `Oui${f.reunionDate ? `, le ${formatDateLong(f.reunionDate)}` : ""}` : f.reunionParents === "non" ? "Non" : "";
    case "formation":
      return f.formation === "aucune" ? "" : `${FORMATION_LABELS[f.formation]}${f.formationDetail ? ` — ${f.formationDetail}` : ""}`;
    default: {
      const value = f[field];
      return typeof value === "string" ? value : "";
    }
  }
}

/** Fiche en lecture seule (version en cours ou version figée). */
export function FicheView({ fiche, budget, labels }: { fiche: FicheData; budget: BudgetSummary; labels: FicheLabels }) {
  return (
    <div className="space-y-6">
      {FORM_STEPS.filter((s) => s.key !== "recapitulatif").map((step) => (
        <section key={step.key} className="card">
          <h2 className="border-b border-slate-200 px-4 py-3 text-base font-semibold text-slate-900">{step.label}</h2>
          <div className="p-4">
            {step.key === "budget" ? (
              <div className="text-sm">
                <p className="font-semibold text-slate-900">{BUDGET_STATUS_LABELS[fiche.budgetStatus]}</p>
                {fiche.budgetStatus === "chiffre" ? (
                  <>
                    <ul className="mt-2 space-y-1">
                      {fiche.budgetLines.map((line, i) => (
                        <li key={i}>
                          {line.label} : {line.amount !== null && line.currency ? formatAmount(toCents(line.amount), line.currency) : "—"}
                          {line.basis === "par_eleve" ? " par élève" : ""} — {line.payer === "familles" ? "familles" : "établissement"}
                        </li>
                      ))}
                    </ul>
                    {budget.totals.map((t) => (
                      <p key={t.currency} className="mt-2 font-semibold">
                        Total {t.currency} : {formatAmount(t.totalCents, t.currency)} (établissement {formatAmount(t.schoolCents, t.currency)}, familles{" "}
                        {formatAmount(t.familiesCents, t.currency)}
                        {t.familyPerStudentCents > 0 ? `, soit ${formatAmount(t.familyPerStudentCents, t.currency)} par élève` : ""})
                      </p>
                    ))}
                  </>
                ) : null}
              </div>
            ) : (
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {step.key === "identification" ? (
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Organisateur</dt>
                    <dd className="mt-0.5 text-sm text-slate-900">{labels.organizerName}</dd>
                  </div>
                ) : null}
                {STEP_FIELDS[step.key as keyof typeof STEP_FIELDS]
                  .filter((field) => fieldApplies(field, fiche.actionType))
                  .map((field) => {
                    const value = display(field, fiche, labels);
                    const long = value.length > 120 || value.includes("\n");
                    return (
                      <div key={field} className={long ? "sm:col-span-2" : undefined}>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {field === "startDate" ? "Date et horaires" : fieldLabel(field, fiche.actionType)}
                        </dt>
                        <dd className="mt-0.5 whitespace-pre-line text-sm text-slate-900">{value || <span className="text-slate-400">—</span>}</dd>
                      </div>
                    );
                  })}
              </dl>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
