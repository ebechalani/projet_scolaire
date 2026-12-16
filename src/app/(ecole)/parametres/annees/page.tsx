import { deleteYearAction, saveYearAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card } from "@/components/ui";
import { formatDateShort } from "@/domain/dates";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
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
  const { years } = await asActor(actor, (db) => loadReferentials(db, actor));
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
      <Card title="Ajouter une année scolaire">
        <ActionForm action={saveYearAction} className="space-y-3" resetOnSuccess>
          <YearFields />
          <SubmitButton>Ajouter</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
