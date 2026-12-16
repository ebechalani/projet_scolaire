import { deleteRefItemAction, saveRefItemAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty } from "@/components/ui";
import { REF_KIND_LABELS, REF_KINDS } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { loadReferentials } from "@/server/services/referentials";

export default async function ListsPage() {
  const actor = await requireAdmin();
  const refs = await asActor(actor, (db) => loadReferentials(db, actor));
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {REF_KINDS.map((kind) => {
        const items = refs.items.filter((i) => i.kind === kind);
        return (
          <Card key={kind} title={REF_KIND_LABELS[kind].plural}>
            {items.length === 0 ? <Empty>Liste vide.</Empty> : null}
            <ul className="divide-y divide-slate-200">
              {items.map((item) => (
                <li key={item.id} className="py-2">
                  <details>
                    <summary className="cursor-pointer text-sm text-slate-900">
                      {item.label}
                      {item.active ? "" : " (désactivé)"}
                    </summary>
                    <ActionForm action={saveRefItemAction} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={item.id} />
                      <input type="hidden" name="kind" value={kind} />
                      <label>
                        <span className="sr-only">Libellé</span>
                        <input name="label" className="input w-64" defaultValue={item.label} required />
                      </label>
                      <label className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" name="active" defaultChecked={item.active} /> Actif
                      </label>
                      <SubmitButton className="btn-secondary">Enregistrer</SubmitButton>
                    </ActionForm>
                    <ActionForm action={deleteRefItemAction} className="mt-2">
                      <input type="hidden" name="id" value={item.id} />
                      <SubmitButton className="btn-danger" confirm={`Supprimer « ${item.label} » ?`}>
                        Supprimer
                      </SubmitButton>
                    </ActionForm>
                  </details>
                </li>
              ))}
            </ul>
            <ActionForm action={saveRefItemAction} className="mt-3 flex flex-wrap items-end gap-2" resetOnSuccess hideSuccess>
              <input type="hidden" name="kind" value={kind} />
              <label>
                <span className="sr-only">{REF_KIND_LABELS[kind].singular}</span>
                <input name="label" className="input w-64" placeholder={REF_KIND_LABELS[kind].singular} required maxLength={200} />
              </label>
              <SubmitButton className="btn-secondary">Ajouter</SubmitButton>
            </ActionForm>
          </Card>
        );
      })}
    </div>
  );
}
