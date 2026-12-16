import { deleteCurrencyAction, saveCurrencyAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty } from "@/components/ui";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { loadReferentials } from "@/server/services/referentials";

export default async function CurrenciesPage() {
  const actor = await requireAdmin();
  const { currencies } = await asActor(actor, (db) => loadReferentials(db, actor));
  return (
    <div className="max-w-3xl space-y-6">
      <Card title="Devises utilisées dans les budgets">
        <p className="mb-3 text-sm text-slate-700">Les totaux sont toujours calculés devise par devise : l&apos;application ne convertit aucun montant.</p>
        {currencies.length === 0 ? <Empty>Aucune devise.</Empty> : null}
        <ul className="divide-y divide-slate-200">
          {currencies.map((c) => (
            <li key={c.code} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <ActionForm action={saveCurrencyAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="code" value={c.code} />
                <input type="hidden" name="existing" value="1" />
                <span className="w-12 pb-2 text-sm font-bold">{c.code}</span>
                <label>
                  <span className="sr-only">Libellé</span>
                  <input name="label" className="input w-56" defaultValue={c.label} />
                </label>
                <label className="flex items-center gap-1.5 pb-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={c.active} /> Active
                </label>
                <SubmitButton className="btn-secondary">Enregistrer</SubmitButton>
              </ActionForm>
              <ActionForm action={deleteCurrencyAction}>
                <input type="hidden" name="code" value={c.code} />
                <SubmitButton className="btn-danger" confirm={`Supprimer la devise ${c.code} ?`}>
                  Supprimer
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Ajouter une devise">
        <ActionForm action={saveCurrencyAction} className="flex flex-wrap items-end gap-2" resetOnSuccess>
          <label>
            <span className="label">Code (3 lettres)</span>
            <input name="code" className="input w-28 uppercase" placeholder="LBP" required maxLength={3} minLength={3} />
          </label>
          <label>
            <span className="label">Libellé</span>
            <input name="label" className="input w-56" placeholder="Livre libanaise" />
          </label>
          <SubmitButton>Ajouter</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
