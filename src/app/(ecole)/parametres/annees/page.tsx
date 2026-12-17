import { archiveYearAction, unarchiveYearAction } from "@/app/actions/archives";
import { deleteYearAction, saveYearAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card } from "@/components/ui";
import { formatDateShort } from "@/domain/dates";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listYearArchives } from "@/server/services/archives";
import { loadReferentials, type SchoolYear } from "@/server/services/referentials";

function YearFields({ year }: { year?: SchoolYear }) {
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      {year ? <input type="hidden" name="id" value={year.id} /> : null}
      <label>
        <span className="label">Libellé</span>
        <input name="label" className="input" defaultValue={year?.label} placeholder="2027-2028" required />
      </label>
      <label>
        <span className="label">Début</span>
        <input name="startDate" type="date" className="input" defaultValue={year?.startDate} required />
      </label>
      <label>
        <span className="label">Fin</span>
        <input name="endDate" type="date" className="input" defaultValue={year?.endDate} required />
      </label>
      <label className="flex items-end gap-2 pb-2 text-sm">
        <input type="checkbox" name="isCurrent" defaultChecked={year?.isCurrent} /> Année en cours
      </label>
    </div>
  );
}

export default async function YearsPage() {
  const actor = await requireAdmin();
  const { years, archives } = await asActor(actor, async (db) => ({
    years: (await loadReferentials(db, actor)).years,
    archives: await listYearArchives(db, actor),
  }));
  const countsOf = (yearId: string) => archives.find((a) => a.yearId === yearId) ?? { yearId, open: 0, closed: 0, archived: 0 };
  return (
    <div className="space-y-6">
      <Card title="Années scolaires">
        <ul className="space-y-4">
          {years.map((year) => (
            <li key={year.id} className="rounded-md border border-slate-200 p-3">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                {year.label} — du {formatDateShort(year.startDate)} au {formatDateShort(year.endDate)}
                {year.isCurrent ? (
                  <Badge tone="success" symbol="✓">
                    En cours
                  </Badge>
                ) : null}
              </p>
              <details>
                <summary className="link cursor-pointer text-sm">Modifier</summary>
                <ActionForm action={saveYearAction} className="mt-3 space-y-3">
                  <YearFields year={year} />
                  <SubmitButton>Enregistrer</SubmitButton>
                </ActionForm>
                <ActionForm action={deleteYearAction} className="mt-2">
                  <input type="hidden" name="id" value={year.id} />
                  <SubmitButton className="btn-danger" confirm={`Supprimer l'année ${year.label} ?`}>
                    Supprimer
                  </SubmitButton>
                </ActionForm>
              </details>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Archivage par année" id="archivage">
        <p className="mb-3 text-sm text-slate-700">
          Archiver une année retire ses dossiers clos (réalisés, annulés, refusés) des listes courantes. Ils restent consultables dans « Archives » par les personnes qui y
          avaient accès, ne sont plus modifiables et gardent leurs versions, documents et décisions. Les dossiers encore ouverts ne sont pas touchés. L&apos;opération est
          réversible et journalisée ; vous ne voyez ici que des nombres.
        </p>
        <ul className="divide-y divide-slate-200">
          {years.map((year) => {
            const c = countsOf(year.id);
            return (
              <li key={year.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">{year.label}</p>
                  <p className="text-xs text-slate-600">
                    {c.open} dossier{c.open > 1 ? "s" : ""} ouvert{c.open > 1 ? "s" : ""} · {c.closed} clos à archiver · {c.archived} archivé{c.archived > 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {c.closed > 0 ? (
                    <ActionForm action={archiveYearAction}>
                      <input type="hidden" name="yearId" value={year.id} />
                      <SubmitButton className="btn-secondary" confirm={`Archiver les ${c.closed} dossier(s) clos de ${year.label} ?`}>
                        Archiver les dossiers clos
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {c.archived > 0 ? (
                    <ActionForm action={unarchiveYearAction}>
                      <input type="hidden" name="yearId" value={year.id} />
                      <SubmitButton className="btn-ghost" confirm={`Désarchiver les ${c.archived} dossier(s) de ${year.label} ?`}>
                        Désarchiver
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {c.closed === 0 && c.archived === 0 ? <span className="text-xs text-slate-600">Rien à archiver</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title="Ajouter une année scolaire">
        <ActionForm action={saveYearAction} className="space-y-3">
          <YearFields />
          <SubmitButton>Ajouter</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
