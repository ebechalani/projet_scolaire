"use client";

import { useState } from "react";
import { saveRuleAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import type { Rule } from "@/domain/circuit";
import { ACTION_TYPE_LABELS, ACTION_TYPES, ROLE_LABELS, VISA_ROLES } from "@/domain/referentiel";

type StepDraft = { key: number; who: string; label: string };
type Options = { cycles: { id: string; name: string }[]; currencies: string[]; members: { id: string; name: string }[] };

const numberOrNull = (raw: string): number | null => {
  if (raw.trim() === "") return null;
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export function RuleForm({ rule, options }: { rule?: Rule; options: Options }) {
  const [name, setName] = useState(rule?.name ?? "");
  const [actionType, setActionType] = useState<string>(rule?.actionType ?? "");
  const [cycleId, setCycleId] = useState(rule?.cycleId ?? "");
  const [budgetMode, setBudgetMode] = useState<Rule["budgetMode"]>(rule?.budgetMode ?? "indifferent");
  const [criterion, setCriterion] = useState<string>(rule?.criterion ?? "cout_total");
  const [currency, setCurrency] = useState(rule?.currency ?? options.currencies[0] ?? "");
  const [amountMin, setAmountMin] = useState(rule?.amountMin != null ? String(rule.amountMin) : "");
  const [amountMax, setAmountMax] = useState(rule?.amountMax != null ? String(rule.amountMax) : "");
  const [active, setActive] = useState(rule?.active ?? true);
  const [steps, setSteps] = useState<StepDraft[]>(
    () => rule?.steps.map((s, i) => ({ key: i, who: s.memberId ? `m:${s.memberId}` : `r:${s.role}`, label: s.label })) ?? [{ key: 0, who: "r:chef_etablissement", label: "" }],
  );
  const [nextKey, setNextKey] = useState(steps.length);
  const isDefault = rule?.isDefault ?? false;

  const payload = JSON.stringify({
    id: rule?.id,
    name,
    actionType: actionType || null,
    cycleId: cycleId || null,
    budgetMode,
    criterion: budgetMode === "montant" ? criterion : null,
    currency: budgetMode === "montant" ? currency : null,
    amountMin: budgetMode === "montant" ? numberOrNull(amountMin) : null,
    amountMax: budgetMode === "montant" ? numberOrNull(amountMax) : null,
    active,
    steps: steps.map((s) => ({
      role: s.who.startsWith("r:") ? s.who.slice(2) : null,
      memberId: s.who.startsWith("m:") ? s.who.slice(2) : null,
      label: s.label,
    })),
  });
  const move = (index: number, delta: number) =>
    setSteps((all) => {
      const next = [...all];
      const target = index + delta;
      if (target < 0 || target >= next.length) return all;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  return (
    <ActionForm action={saveRuleAction} className="space-y-4" resetOnSuccess={false}>
      <input type="hidden" name="rule" value={payload} />
      <label className="block">
        <span className="label">Nom de la règle</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </label>
      {isDefault ? (
        <p className="text-sm text-slate-700">Le circuit par défaut s&apos;applique lorsqu&apos;aucune autre règle ne correspond : seules ses étapes sont modifiables.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="label">Type d&apos;action</span>
              <select className="input" value={actionType} onChange={(e) => setActionType(e.target.value)}>
                <option value="">Tous les types</option>
                {ACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Cycle</span>
              <select className="input" value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
                <option value="">Tous les cycles</option>
                {options.cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Condition de budget</span>
              <select className="input" value={budgetMode} onChange={(e) => setBudgetMode(e.target.value as Rule["budgetMode"])}>
                <option value="indifferent">Indifférente</option>
                <option value="gratuit">Action gratuite</option>
                <option value="montant">Selon un montant</option>
              </select>
            </label>
          </div>
          {budgetMode === "montant" ? (
            <div className="grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
              <label>
                <span className="label">Critère</span>
                <select className="input" value={criterion} onChange={(e) => setCriterion(e.target.value)}>
                  <option value="cout_total">Coût total</option>
                  <option value="part_ecole">Part de l&apos;école</option>
                </select>
              </label>
              <label>
                <span className="label">Devise</span>
                <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {options.currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">À partir de (inclus)</span>
                <input className="input" inputMode="decimal" value={amountMin} onChange={(e) => setAmountMin(e.target.value)} />
              </label>
              <label>
                <span className="label">Jusqu&apos;à (exclu)</span>
                <input className="input" inputMode="decimal" value={amountMax} onChange={(e) => setAmountMax(e.target.value)} />
              </label>
              <p className="hint sm:col-span-4">
                Les bornes sont celles de votre établissement : l&apos;application n&apos;impose aucun seuil. Un montant exprimé dans une autre devise, ou
                inconnu, ne déclenche pas cette règle et conduit à un examen explicite.
              </p>
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Règle active
          </label>
        </>
      )}

      <fieldset>
        <legend className="label">Étapes, dans l&apos;ordre des visas</legend>
        <ol className="space-y-2">
          {steps.map((step, i) => (
            <li key={step.key} className="grid gap-2 rounded-md border border-slate-200 p-2 sm:grid-cols-12">
              <span className="pt-2 text-sm font-semibold sm:col-span-1">{i + 1}.</span>
              <label className="sm:col-span-4">
                <span className="sr-only">Responsable de l&apos;étape {i + 1}</span>
                <select className="input" value={step.who} onChange={(e) => setSteps((all) => all.map((s) => (s.key === step.key ? { ...s, who: e.target.value } : s)))}>
                  <optgroup label="Un rôle">
                    {VISA_ROLES.map((r) => (
                      <option key={r} value={`r:${r}`}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Une personne habilitée">
                    {options.members.map((m) => (
                      <option key={m.id} value={`m:${m.id}`}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <label className="sm:col-span-4">
                <span className="sr-only">Libellé de l&apos;étape {i + 1}</span>
                <input className="input" placeholder="Libellé (facultatif)" value={step.label} onChange={(e) => setSteps((all) => all.map((s) => (s.key === step.key ? { ...s, label: e.target.value } : s)))} />
              </label>
              <div className="flex gap-1 sm:col-span-3 sm:justify-end">
                <button type="button" className="btn-secondary px-2" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Monter l'étape ${i + 1}`}>
                  ↑
                </button>
                <button type="button" className="btn-secondary px-2" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label={`Descendre l'étape ${i + 1}`}>
                  ↓
                </button>
                <button type="button" className="btn-danger px-2" onClick={() => setSteps((all) => all.filter((s) => s.key !== step.key))} disabled={steps.length === 1}>
                  Retirer
                </button>
              </div>
            </li>
          ))}
        </ol>
        {steps.length < 8 ? (
          <button
            type="button"
            className="btn-secondary mt-2"
            onClick={() => {
              setSteps((all) => [...all, { key: nextKey, who: "r:chef_etablissement", label: "" }]);
              setNextKey((k) => k + 1);
            }}
          >
            Ajouter une étape
          </button>
        ) : null}
      </fieldset>
      <SubmitButton>{rule ? "Enregistrer la règle" : "Créer la règle"}</SubmitButton>
    </ActionForm>
  );
}
