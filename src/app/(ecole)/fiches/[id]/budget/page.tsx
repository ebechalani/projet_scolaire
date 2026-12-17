import Link from "next/link";
import { FinanceForm } from "@/components/finance-form";
import { Alert, Card, Empty } from "@/components/ui";
import { formatAmount, toCents } from "@/domain/budget";
import { BUDGET_STATUS_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { loadReferentials } from "@/server/services/referentials";
import { seesFinanceNotes } from "@/server/services/workflow";

export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { fiche, budget, core } = dossier.project;
  const { access, finance } = dossier;
  const seesNotes = seesFinanceNotes(actor, access);
  const currencies = access.canEditFinance
    ? (await asActor(actor, (db) => loadReferentials(db, actor))).currencies.filter((c) => c.active).map((c) => c.code)
    : [];

  return (
    <div className="space-y-6">
      <Card
        title="Besoins exprimés par l'organisateur"
        actions={
          access.canEdit ? (
            <Link href={`/fiches/${id}/fiche?etape=budget`} className="btn-secondary">
              Modifier le budget
            </Link>
          ) : null
        }
      >
        <p className="text-sm font-semibold text-slate-900">{BUDGET_STATUS_LABELS[fiche.budgetStatus]}</p>
        {fiche.budgetStatus === "inconnu" ? (
          <p className="mt-1 text-sm text-slate-700">Un montant inconnu n&apos;est jamais traité comme une action gratuite : le dossier relève d&apos;un examen explicite.</p>
        ) : null}
        {fiche.budgetStatus === "chiffre" ? (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Libellé</th>
                    <th className="py-2 pr-4 text-right">Montant</th>
                    <th className="py-2 pr-4">Base</th>
                    <th className="py-2">À la charge de</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {fiche.budgetLines.map((line, i) => (
                    <tr key={i}>
                      <td className="py-2 pr-4">{line.label}</td>
                      <td className="py-2 pr-4 text-right">{line.amount !== null && line.currency ? formatAmount(toCents(line.amount), line.currency) : "—"}</td>
                      <td className="py-2 pr-4">{line.basis === "par_eleve" ? `Par élève${fiche.headcount ? ` × ${fiche.headcount}` : ""}` : "Montant global"}</td>
                      <td className="py-2">{line.payer === "familles" ? "Familles" : "Établissement"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {budget.incomplete ? (
              <div className="mt-3">
                <Alert tone="warning">
                  <p>Un montant « par élève » ne peut pas être totalisé tant que l&apos;effectif prévisionnel n&apos;est pas renseigné.</p>
                </Alert>
              </div>
            ) : null}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {budget.totals.map((t) => (
                <dl key={t.currency} className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <dt>Coût total ({t.currency})</dt>
                    <dd>{formatAmount(t.totalCents, t.currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Part de l&apos;établissement</dt>
                    <dd>{formatAmount(t.schoolCents, t.currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Part des familles</dt>
                    <dd>{formatAmount(t.familiesCents, t.currency)}</dd>
                  </div>
                  {t.familyPerStudentCents > 0 ? (
                    <div className="flex justify-between">
                      <dt>Contribution par élève</dt>
                      <dd>{formatAmount(t.familyPerStudentCents, t.currency)}</dd>
                    </div>
                  ) : null}
                </dl>
              ))}
            </div>
            <p className="hint mt-2">Les totaux sont calculés devise par devise, sans conversion.</p>
          </>
        ) : null}
        {fiche.besoinsFinanciers ? (
          <p className="mt-3 whitespace-pre-line text-sm text-slate-800">
            <span className="font-semibold">Moyens financiers nécessaires : </span>
            {fiche.besoinsFinanciers}
          </p>
        ) : null}
      </Card>

      {core.currentVersion > 0 ? (
        <Card title="Section réservée au service financier">
          {access.canEditFinance ? (
            <FinanceForm projectId={id} lines={finance.lines} notes={finance.notes} currencies={currencies} />
          ) : finance.lines.length === 0 ? (
            <Empty>Le service financier n&apos;a encore rien saisi pour ce dossier.</Empty>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Libellé</th>
                  <th className="py-2 pr-4">Nature</th>
                  <th className="py-2 pr-4">Phase</th>
                  <th className="py-2 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {finance.lines.map((line, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-4">{line.label}</td>
                    <td className="py-2 pr-4">{line.nature === "recette" ? "Recette" : "Dépense"}</td>
                    <td className="py-2 pr-4">{line.phase === "realise" ? "Réalisé" : "Prévisionnel"}</td>
                    <td className="py-2 text-right">{line.amount !== null ? formatAmount(toCents(line.amount), line.currency) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {finance.totals.length > 0 ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {finance.totals.map((t) => (
                <dl key={`${t.currency}-${t.phase}`} className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="font-semibold text-slate-900">
                    {t.phase === "realise" ? "Réalisé" : "Prévisionnel"} ({t.currency})
                  </p>
                  <div className="flex justify-between">
                    <dt>Recettes</dt>
                    <dd>{formatAmount(t.recettesCents, t.currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Dépenses</dt>
                    <dd>{formatAmount(t.depensesCents, t.currency)}</dd>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <dt>Solde</dt>
                    <dd>{formatAmount(t.soldeCents, t.currency)}</dd>
                  </div>
                </dl>
              ))}
            </div>
          ) : null}
          {!access.canEditFinance && seesNotes && finance.notes ? (
            <p className="mt-3 whitespace-pre-line text-sm text-slate-800">
              <span className="font-semibold">Notes du service financier : </span>
              {finance.notes}
            </p>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
