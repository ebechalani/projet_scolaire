import Link from "next/link";
import { ProjectFiltersForm } from "@/components/project-filters";
import { Alert, Card, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { formatAmount } from "@/domain/budget";
import { formatPeriod } from "@/domain/dates";
import { ACTION_TYPE_LABELS, PROJECT_STATUS_LABELS, PROJECT_STATUSES } from "@/domain/referentiel";
import { decisionDelayDays, type Breakdown, type CostTotals } from "@/domain/statistiques";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listDirectory } from "@/server/services/members";
import { loadReferentials } from "@/server/services/referentials";
import { activeFilterCount, filtersQuery, getStatistics, parseProjectFilters, scopeLabel } from "@/server/services/stats";

export const metadata = { title: "Statistiques" };

const DETAIL_LIMIT = 200;

function days(value: number): string {
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} jour${value >= 2 ? "s" : ""}`;
}

function Counter({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <p className="mt-1 text-3xl font-bold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-600">{hint}</p>
    </div>
  );
}

function BreakdownTable({ title, lines, note, first }: { title: string; lines: Breakdown[]; note?: string; first: string }) {
  if (lines.length === 0) return null;
  return (
    <Card title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-500">
            <tr>
              <th scope="col" className="py-1.5 pr-3">{first}</th>
              <th scope="col" className="py-1.5 pr-3 text-right">Proposées</th>
              <th scope="col" className="py-1.5 pr-3 text-right">Validées</th>
              <th scope="col" className="py-1.5 text-right">Réalisées</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {lines.map((l) => (
              <tr key={l.key}>
                <th scope="row" className="py-1.5 pr-3 font-normal text-slate-900">{l.label}</th>
                <td className="py-1.5 pr-3 text-right tabular-nums">{l.proposed}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{l.validated}</td>
                <td className="py-1.5 text-right tabular-nums">{l.realized}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note ? <p className="hint mt-2">{note}</p> : null}
    </Card>
  );
}

function CostCells({ totals, currency }: { totals: CostTotals; currency: string }) {
  return (
    <>
      <td className="py-1.5 pr-3 text-right tabular-nums">{formatAmount(totals.schoolCents, currency)}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{formatAmount(totals.familiesCents, currency)}</td>
      <td className="py-1.5 text-right font-semibold tabular-nums">{formatAmount(totals.totalCents, currency)}</td>
    </>
  );
}

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const filters = { ...parseProjectFilters(await searchParams), q: "" };
  const tz = actor.school.timezone;
  const { data, refs, directory } = await asActor(actor, async (db) => ({
    data: await getStatistics(db, actor, filters),
    refs: await loadReferentials(db, actor),
    directory: await listDirectory(db, actor),
  }));
  const { stats: s, projects } = data;
  const active = activeFilterCount(filters);
  const query = filtersQuery(filters);
  const reportYear = filters.yearId || refs.years.find((y) => y.isCurrent)?.id || refs.years[0]?.id || "";
  const reportYearLabel = refs.years.find((y) => y.id === reportYear)?.label ?? "";

  return (
    <>
      <PageHeader
        title="Statistiques"
        subtitle={`Chiffres calculés sur les ${scopeLabel(actor)}. Les brouillons jamais déposés ne sont pas comptés.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/api/statistiques/export${query ? `?${query}` : ""}`} className="btn-secondary" download>
              Exporter le détail (CSV pour Excel)
            </a>
            {reportYear ? (
              <Link href={`/statistiques/bilan-annuel?annee=${reportYear}`} className="btn-secondary">
                Bilan annuel {reportYearLabel}
              </Link>
            ) : null}
          </div>
        }
      />

      <details className="card mb-6" open={active > 0}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">Filtres{active > 0 ? ` (${active} actif${active > 1 ? "s" : ""})` : ""}</summary>
        <div className="mt-4">
          <ProjectFiltersForm
            action="/statistiques"
            filters={filters}
            refs={refs}
            teachers={directory.filter((m) => m.roles.includes("enseignant"))}
            statuses={PROJECT_STATUSES.filter((st) => st !== "brouillon")}
            active={active}
          />
        </div>
      </details>

      {data.truncated ? (
        <div className="mb-6">
          <Alert tone="warning" title="Résultat partiel">
            <p>Le nombre de fiches dépasse la limite de calcul : resserrez les filtres (une année scolaire, par exemple) pour obtenir des chiffres complets.</p>
          </Alert>
        </div>
      ) : null}

      {s.proposed === 0 ? (
        <Empty>{active > 0 ? "Aucune fiche déposée ne correspond à ces filtres." : "Aucune fiche déposée ne vous est accessible pour le moment."}</Empty>
      ) : (
        <div className="space-y-6">
          <section aria-label="Totaux" className="grid gap-4 sm:grid-cols-3">
            <Counter label="Actions proposées" value={s.proposed} hint="Fiches déposées au moins une fois, comptées une seule fois même avec plusieurs enseignants." />
            <Counter label="Actions validées" value={s.validated} hint="Tous les visas obtenus, actions réalisées comprises." />
            <Counter label="Actions réalisées" value={s.realized} hint="Réalisation confirmée par l'équipe : une date passée ne suffit pas." />
          </section>
          <p className="text-sm text-slate-700">
            Autres fiches : {s.pending} en cours d&apos;examen ou de correction · {s.refused} refusée{s.refused > 1 ? "s" : ""} · {s.cancelled} annulée
            {s.cancelled > 1 ? "s" : ""}.
            {s.headcountRealized > 0 ? ` Les actions réalisées totalisent ${s.headcountRealized} participations d'élèves prévues (un même élève peut participer à plusieurs actions).` : ""}
          </p>

          <Card title="Coûts prévisionnels, par devise">
            {s.costs.length === 0 ? (
              <p className="text-sm text-slate-700">Aucun budget chiffré parmi ces fiches.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="text-xs uppercase text-slate-500">
                    <tr>
                      <th scope="col" className="py-1.5 pr-3">Devise et périmètre</th>
                      <th scope="col" className="py-1.5 pr-3 text-right">Établissement</th>
                      <th scope="col" className="py-1.5 pr-3 text-right">Familles</th>
                      <th scope="col" className="py-1.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {s.costs.flatMap((c) => [
                      <tr key={`${c.currency}-p`}>
                        <th scope="row" className="py-1.5 pr-3 font-normal">{c.currency} — actions proposées (hors refusées et annulées)</th>
                        <CostCells totals={c.proposed} currency={c.currency} />
                      </tr>,
                      <tr key={`${c.currency}-v`}>
                        <th scope="row" className="py-1.5 pr-3 font-normal">{c.currency} — actions validées</th>
                        <CostCells totals={c.validated} currency={c.currency} />
                      </tr>,
                      <tr key={`${c.currency}-r`}>
                        <th scope="row" className="py-1.5 pr-3 font-normal">{c.currency} — actions réalisées</th>
                        <CostCells totals={c.realized} currency={c.currency} />
                      </tr>,
                    ])}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint mt-2">
              Budget prévisionnel saisi par l&apos;organisateur. {s.budget.free} action{s.budget.free > 1 ? "s" : ""} gratuite{s.budget.free > 1 ? "s" : ""}, {s.budget.costed} au
              budget chiffré{s.budget.unknown > 0 ? `, ${s.budget.unknown} au montant non connu (non comptée${s.budget.unknown > 1 ? "s" : ""})` : ""}.
              {s.costs.length > 1 ? " Les devises ne sont jamais additionnées entre elles." : ""}
              {s.budget.incomplete > 0 ? ` ${s.budget.incomplete} budget${s.budget.incomplete > 1 ? "s comportent" : " comporte"} un montant par élève sans effectif, non totalisé.` : ""}
            </p>
            {s.realizedSpending.length > 0 ? (
              <ul className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm text-slate-800">
                {s.realizedSpending.map((r) => (
                  <li key={r.currency}>
                    Dépenses réalisées saisies par le service financier en {r.currency} : <strong>{formatAmount(r.totalCents, r.currency)}</strong> pour {r.projects} action
                    {r.projects > 1 ? "s" : ""} (établissement {formatAmount(r.schoolCents, r.currency)}, familles {formatAmount(r.familiesCents, r.currency)}).
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card title="Durée entre le dépôt et la décision">
            {s.delay ? (
              <p className="text-sm text-slate-800">
                En moyenne <strong>{days(s.delay.averageDays)}</strong> entre le premier dépôt et la décision finale (médiane {days(s.delay.medianDays)}, délai le plus long{" "}
                {days(s.delay.maxDays)}), sur {s.delay.count} dossier{s.delay.count > 1 ? "s" : ""} décidé{s.delay.count > 1 ? "s" : ""}.
              </p>
            ) : (
              <p className="text-sm text-slate-700">Aucune de ces fiches n&apos;a encore reçu de décision finale.</p>
            )}
            <p className="hint mt-2">Décision finale : dernier visa du circuit ou refus. Les demandes de compléments n&apos;arrêtent pas le décompte.</p>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <BreakdownTable title="Par type d'action" first="Type" lines={s.byType} />
            <BreakdownTable title="Par mois" first="Mois de début" lines={s.byMonth} />
            <BreakdownTable title="Par cycle" first="Cycle" lines={s.byCycle} note="Une action qui concerne plusieurs cycles est comptée dans chacun : la somme peut dépasser le total général." />
            <BreakdownTable title="Par niveau" first="Niveau" lines={s.byLevel} note="Une action qui concerne plusieurs niveaux est comptée dans chacun." />
            <BreakdownTable
              title="Par enseignant"
              first="Organisateur ou coorganisateur"
              lines={s.byTeacher}
              note="Une action portée par deux enseignants apparaît sur la ligne de chacun, mais ne compte qu'une fois dans le total général."
            />
            <BreakdownTable title="Par discipline" first="Discipline" lines={s.byDiscipline} />
            <BreakdownTable title="Par axe du projet d'établissement" first="Axe" lines={s.byAxis} />
            <BreakdownTable title="Par parcours éducatif" first="Parcours" lines={s.byPath} />
            <BreakdownTable title="Par objectif de développement durable" first="ODD" lines={s.byOdd} />
            <BreakdownTable title="Formation liée au projet" first="Formation" lines={s.byFormation} />
          </div>

          <Card title={`Détail des fiches accessibles (${projects.length})`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th scope="col" className="py-2 pr-4">Action</th>
                    <th scope="col" className="py-2 pr-4">Date et public</th>
                    <th scope="col" className="py-2 pr-4">Statut</th>
                    <th scope="col" className="py-2 pr-4">Coût prévisionnel</th>
                    <th scope="col" className="py-2">Décision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {projects.slice(0, DETAIL_LIMIT).map((p) => {
                    const delay = decisionDelayDays(p);
                    return (
                      <tr key={p.id} className="align-top">
                        <td className="py-2 pr-4">
                          <Link href={`/fiches/${p.id}`} prefetch={false} className="link">
                            {p.title}
                          </Link>
                          <p className="text-xs text-slate-600">
                            {p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "Type à préciser"} · {[p.organizer.name, ...p.coorganizers.map((c) => c.name)].join(", ")}
                          </p>
                        </td>
                        <td className="py-2 pr-4">
                          {p.startDate ? formatPeriod(p.startDate, p.endDate, null, null) : "Date à préciser"}
                          <p className="text-xs text-slate-600">{p.classNames.join(", ")}</p>
                        </td>
                        <td className="py-2 pr-4">
                          <StatusBadge label={PROJECT_STATUS_LABELS[p.status]} />
                          {p.archived ? <p className="mt-1 text-xs text-slate-600">Archivé</p> : null}
                        </td>
                        <td className="py-2 pr-4">
                          {p.budgetStatus === "gratuit"
                            ? "Gratuit"
                            : p.budgetStatus !== "chiffre"
                              ? "Montant non connu"
                              : p.budget.totals.length === 0
                                ? "Aucune ligne"
                                : p.budget.totals.map((t) => <span key={t.currency} className="block tabular-nums">{formatAmount(t.totalCents, t.currency)}</span>)}
                        </td>
                        <td className="py-2">{delay === null ? "—" : `en ${days(delay)}`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {projects.length > DETAIL_LIMIT ? (
              <p className="hint mt-2">
                Les {DETAIL_LIMIT} premières fiches sont affichées ; l&apos;export CSV contient les {projects.length}.
              </p>
            ) : null}
            <p className="hint mt-2">Fuseau des dates : {tz}. L&apos;export CSV reprend ces fiches avec toutes leurs colonnes (séparateur point-virgule, décimales à la virgule).</p>
          </Card>
        </div>
      )}
    </>
  );
}
