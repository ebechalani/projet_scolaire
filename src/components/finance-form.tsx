"use client";

import { useState } from "react";
import { saveFinanceAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import type { FinanceLineInput } from "@/domain/budget";

type Row = Omit<FinanceLineInput, "amount"> & { amount: string; key: number };

export function FinanceForm({ projectId, lines, notes, currencies }: { projectId: string; lines: FinanceLineInput[]; notes: string; currencies: string[] }) {
  const [rows, setRows] = useState<Row[]>(() => lines.map((l, i) => ({ ...l, amount: l.amount === null ? "" : String(l.amount), key: i })));
  const [nextKey, setNextKey] = useState(lines.length);
  const update = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    setRows((all) => [...all, { key: nextKey, label: "", amount: "", currency: currencies[0] ?? "", nature: "depense", phase: "previsionnel", payer: "etablissement" }]);
    setNextKey((k) => k + 1);
  };

  return (
    <ActionForm action={saveFinanceAction} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="lineCount" value={rows.length} />
      {rows.length === 0 ? <p className="text-sm text-slate-600">Aucune ligne pour le moment.</p> : null}
      {rows.map((row, i) => (
        <fieldset key={row.key} className="grid gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-6">
          <legend className="sr-only">Ligne {i + 1}</legend>
          <label className="sm:col-span-2">
            <span className="label">Libellé</span>
            <input name={`label-${i}`} className="input" value={row.label} onChange={(e) => update(row.key, { label: e.target.value })} maxLength={200} />
          </label>
          <label>
            <span className="label">Montant</span>
            <input name={`amount-${i}`} className="input" inputMode="decimal" value={row.amount} onChange={(e) => update(row.key, { amount: e.target.value })} />
          </label>
          <label>
            <span className="label">Devise</span>
            <select name={`currency-${i}`} className="input" value={row.currency} onChange={(e) => update(row.key, { currency: e.target.value })}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Nature</span>
            <select name={`nature-${i}`} className="input" value={row.nature} onChange={(e) => update(row.key, { nature: e.target.value as Row["nature"] })}>
              <option value="depense">Dépense</option>
              <option value="recette">Recette</option>
            </select>
          </label>
          <label>
            <span className="label">Phase</span>
            <select name={`phase-${i}`} className="input" value={row.phase} onChange={(e) => update(row.key, { phase: e.target.value as Row["phase"] })}>
              <option value="previsionnel">Prévisionnel</option>
              <option value="realise">Réalisé</option>
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="label">À la charge de</span>
            <select name={`payer-${i}`} className="input" value={row.payer} onChange={(e) => update(row.key, { payer: e.target.value as Row["payer"] })}>
              <option value="etablissement">Établissement</option>
              <option value="familles">Familles</option>
            </select>
          </label>
          <div className="flex items-end sm:col-span-4 sm:justify-end">
            <button type="button" className="btn-danger" onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}>
              Retirer la ligne
            </button>
          </div>
        </fieldset>
      ))}
      <button type="button" className="btn-secondary" onClick={add}>
        Ajouter une ligne
      </button>
      <label className="block">
        <span className="label">Notes du service financier</span>
        <textarea name="notes" rows={3} className="input" defaultValue={notes} maxLength={4000} />
        <span className="hint">Notes internes : jamais reprises dans les documents destinés aux familles.</span>
      </label>
      <SubmitButton>Enregistrer la section financière</SubmitButton>
    </ActionForm>
  );
}
