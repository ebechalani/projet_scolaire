import { formatAmount, toCents, type BudgetSummary } from "@/domain/budget";
import { fieldApplies, FORM_STEPS, type FicheData } from "@/domain/fiche";
import { displayField, fieldTitle, STEP_FIELDS, type FicheLabels } from "@/domain/fiche-lecture";
import { BUDGET_STATUS_LABELS } from "@/domain/referentiel";

export type { FicheLabels } from "@/domain/fiche-lecture";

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
                    const value = displayField(field, fiche, labels);
                    const long = value.length > 120 || value.includes("\n");
                    return (
                      <div key={field} className={long ? "sm:col-span-2" : undefined}>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {fieldTitle(field, fiche)}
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
