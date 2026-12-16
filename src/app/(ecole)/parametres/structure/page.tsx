import { deleteStructureAction, saveStructureAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty } from "@/components/ui";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { loadReferentials } from "@/server/services/referentials";

function AddForm({ kind, parentId, label, placeholder }: { kind: string; parentId?: string; label: string; placeholder: string }) {
  return (
    <ActionForm action={saveStructureAction} className="flex flex-wrap items-end gap-2" resetOnSuccess hideSuccess>
      <input type="hidden" name="kind" value={kind} />
      {parentId ? <input type="hidden" name="parentId" value={parentId} /> : null}
      <label>
        <span className="sr-only">{label}</span>
        <input name="name" className="input w-48" placeholder={placeholder} required maxLength={200} />
      </label>
      <SubmitButton className="btn-secondary">{label}</SubmitButton>
    </ActionForm>
  );
}

function EditForm({ kind, id, parentId, name, active }: { kind: string; id: string; parentId?: string; name: string; active?: boolean }) {
  return (
    <details className="inline-block align-top">
      <summary className="cursor-pointer text-xs text-slate-600 underline">modifier</summary>
      <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-white p-3">
        <ActionForm action={saveStructureAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          {parentId ? <input type="hidden" name="parentId" value={parentId} /> : null}
          <label>
            <span className="sr-only">Nom</span>
            <input name="name" className="input w-44" defaultValue={name} required />
          </label>
          {kind === "class" ? (
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="active" defaultChecked={active} /> Active
            </label>
          ) : null}
          <SubmitButton className="btn-secondary">Enregistrer</SubmitButton>
        </ActionForm>
        <ActionForm action={deleteStructureAction}>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn-danger" confirm={`Supprimer « ${name} » ?`}>
            Supprimer
          </SubmitButton>
        </ActionForm>
      </div>
    </details>
  );
}

export default async function StructurePage() {
  const actor = await requireAdmin();
  const refs = await asActor(actor, (db) => loadReferentials(db, actor));
  return (
    <div className="space-y-6">
      {refs.cycles.length === 0 ? <Empty>Aucun cycle. Commencez par en créer un.</Empty> : null}
      {refs.cycles.map((cycle) => (
        <Card key={cycle.id} title={cycle.name} actions={<EditForm kind="cycle" id={cycle.id} name={cycle.name} />}>
          <ul className="space-y-3">
            {refs.levels
              .filter((l) => l.cycleId === cycle.id)
              .map((level) => (
                <li key={level.id} className="rounded-md border border-slate-200 p-3">
                  <div className="text-sm font-semibold text-slate-900">
                    {level.name} <EditForm kind="level" id={level.id} parentId={cycle.id} name={level.name} />
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {refs.classes
                      .filter((c) => c.levelId === level.id)
                      .map((c) => (
                        <li key={c.id} className={`rounded border px-2 py-1 text-sm ${c.active ? "border-slate-300 bg-slate-50" : "border-dashed border-slate-300 text-slate-500"}`}>
                          {c.name}
                          {c.active ? "" : " (inactive)"} <EditForm kind="class" id={c.id} parentId={level.id} name={c.name} active={c.active} />
                        </li>
                      ))}
                  </ul>
                  <div className="mt-2">
                    <AddForm kind="class" parentId={level.id} label="Ajouter une classe" placeholder="Par exemple : 4e B" />
                  </div>
                </li>
              ))}
          </ul>
          <div className="mt-3">
            <AddForm kind="level" parentId={cycle.id} label="Ajouter un niveau" placeholder="Par exemple : 4e" />
          </div>
        </Card>
      ))}
      <Card title="Ajouter un cycle">
        <AddForm kind="cycle" label="Ajouter un cycle" placeholder="Par exemple : Collège" />
      </Card>
    </div>
  );
}
