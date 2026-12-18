import { deleteRuleAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { RuleForm } from "@/components/rule-form";
import { Alert, Badge, Card } from "@/components/ui";
import { CIRCUIT_MODE_LABELS, describeRule, findAmbiguities, type CircuitSelection, type RuleStep } from "@/domain/circuit";
import { ACTION_TYPE_LABELS, ACTION_TYPES, ROLE_LABELS, type ActionType } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listDirectory } from "@/server/services/members";
import { loadReferentials } from "@/server/services/referentials";
import { loadRules, previewCircuit } from "@/server/services/workflow-config";

export default async function CircuitsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireAdmin();
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const amount = (key: string) => {
    const raw = get(key).replace(",", ".").trim();
    const n = Number(raw);
    return raw !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const previewType = (ACTION_TYPES as readonly string[]).includes(get("type")) ? (get("type") as ActionType) : null;
  const previewBudget = (["gratuit", "chiffre", "inconnu"] as const).find((b) => b === get("budget")) ?? "gratuit";

  const data = await asActor(actor, async (db) => {
    const refs = await loadReferentials(db, actor);
    const rules = await loadRules(db, actor.schoolId);
    const directory = await listDirectory(db, actor);
    let preview: CircuitSelection | null = null;
    if (previewType) {
      preview = await previewCircuit(db, actor, {
        actionType: previewType,
        cycleId: refs.cycles.some((c) => c.id === get("cycle")) ? get("cycle") : null,
        budgetStatus: previewBudget,
        currency: get("devise") || null,
        schoolAmount: amount("ecole"),
        familiesAmount: amount("familles"),
      });
    }
    return { refs, rules, directory, preview };
  });
  const { refs, rules, directory, preview } = data;
  const ambiguities = findAmbiguities(rules);
  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? id;
  const cycleName = (id: string | null) => (id ? refs.cycles.find((c) => c.id === id)?.name : null);
  const memberName = (id: string | null) => directory.find((m) => m.id === id)?.displayName ?? "personne retirée";
  const stepText = (s: RuleStep) => `${s.label} (${s.memberId ? memberName(s.memberId) : s.role ? ROLE_LABELS[s.role] : "—"})`;
  const options = {
    cycles: refs.cycles.map((c) => ({ id: c.id, name: c.name })),
    currencies: refs.currencies.filter((c) => c.active).map((c) => c.code),
    members: directory.map((m) => ({ id: m.id, name: m.displayName })),
  };
  const custom = rules.filter((r) => !r.isDefault);
  const defaultRule = rules.find((r) => r.isDefault);

  return (
    <div className="space-y-6">
      <Alert tone="info" title="Comment un circuit est choisi">
        <p>
          Au dépôt d&apos;une fiche, la règle active la plus précise s&apos;applique (type d&apos;action, puis cycle, puis budget). Si aucune règle ne
          correspond, le circuit par défaut est utilisé. Si le montant est inconnu ou exprimé dans une devise qu&apos;aucune règle ne prévoit, le
          dossier part en examen explicite : il n&apos;est jamais traité comme une action gratuite.
        </p>
        <p>Une modification ne change pas le circuit des dossiers déjà déposés. Personne ne peut valider sa propre demande.</p>
        <p>
          Chaque étape est confiée à un rôle ou à une personne nommée, et n&apos;est sollicitée qu&apos;une fois la précédente accordée. Exemple : 1. « Validation
          des dates » par la vie scolaire (CPE), 2. le proviseur adjoint, 3. le service financier — ou une personne précise de ce service. La vie scolaire et la
          direction de cycle ne visent que les fiches des cycles qu&apos;elles suivent.
        </p>
      </Alert>

      {ambiguities.length > 0 ? (
        <Alert tone="warning" title="Règles ambiguës">
          <ul className="list-disc space-y-1 pl-5">
            {ambiguities.map((a, i) => (
              <li key={i}>
                « {ruleName(a.a)} » et « {ruleName(a.b)} » : {a.reason}.
              </li>
            ))}
          </ul>
          <p>Tant que l&apos;ambiguïté subsiste, les dossiers concernés partent en examen explicite au lieu d&apos;un circuit automatique.</p>
        </Alert>
      ) : null}

      <Card title="Règles de l'établissement">
        {custom.length === 0 ? <p className="text-sm text-slate-600">Aucune règle particulière : toutes les fiches suivent le circuit par défaut.</p> : null}
        <ul className="space-y-4">
          {custom.map((rule) => (
            <li key={rule.id} className="rounded-md border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">{rule.name}</p>
                <Badge tone={rule.active ? "success" : "neutral"} symbol={rule.active ? "✓" : "⏸"}>
                  {rule.active ? "Active" : "Inactive"}
                </Badge>
              </div>
              <p className="text-sm text-slate-700">{describeRule(rule, cycleName(rule.cycleId))}</p>
              <p className="mt-1 text-sm text-slate-900">Étapes : {rule.steps.map(stepText).join(" → ")}</p>
              <details className="mt-2">
                <summary className="link cursor-pointer text-sm">Modifier</summary>
                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <RuleForm rule={rule} options={options} />
                  <ActionForm action={deleteRuleAction} className="mt-3 border-t border-slate-200 pt-3">
                    <input type="hidden" name="ruleId" value={rule.id} />
                    <SubmitButton className="btn-danger" confirm={`Supprimer la règle « ${rule.name} » ?`}>
                      Supprimer la règle
                    </SubmitButton>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>

      {defaultRule ? (
        <Card title="Circuit par défaut">
          <p className="text-sm text-slate-900">Étapes : {defaultRule.steps.map(stepText).join(" → ")}</p>
          <details className="mt-2">
            <summary className="link cursor-pointer text-sm">Modifier le circuit par défaut</summary>
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3">
              <RuleForm rule={defaultRule} options={options} />
            </div>
          </details>
        </Card>
      ) : null}

      <Card title="Ajouter une règle">
        <RuleForm key={`nouvelle-${rules.length}`} options={options} />
      </Card>

      <Card title="Aperçu pour une fiche test" id="apercu">
        <p className="mb-3 text-sm text-slate-700">Décrivez une fiche fictive pour voir le circuit qui lui serait appliqué. Rien n&apos;est enregistré.</p>
        <form action="/parametres/circuits#apercu" className="grid items-end gap-3 sm:grid-cols-6">
          <label className="sm:col-span-2">
            <span className="label">Type d&apos;action</span>
            <select name="type" className="input" defaultValue={previewType ?? "sortie"}>
              {ACTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACTION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Cycle</span>
            <select name="cycle" className="input" defaultValue={get("cycle")}>
              <option value="">Indifférent</option>
              {refs.cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Budget</span>
            <select name="budget" className="input" defaultValue={previewBudget}>
              <option value="gratuit">Gratuit</option>
              <option value="chiffre">Chiffré</option>
              <option value="inconnu">Pas encore connu</option>
            </select>
          </label>
          <label>
            <span className="label">Devise</span>
            <select name="devise" className="input" defaultValue={get("devise")}>
              {options.currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Part école</span>
            <input name="ecole" className="input" inputMode="decimal" defaultValue={get("ecole")} />
          </label>
          <label>
            <span className="label">Part familles</span>
            <input name="familles" className="input" inputMode="decimal" defaultValue={get("familles")} />
          </label>
          <button type="submit" className="btn-secondary sm:col-span-2">
            Voir le circuit obtenu
          </button>
        </form>
        {preview ? (
          <div role="status" className="mt-4 rounded-md border border-slate-300 bg-slate-50 p-3 text-sm">
            <p className="font-semibold text-slate-900">
              {CIRCUIT_MODE_LABELS[preview.mode]}
              {preview.ruleName ? ` : ${preview.ruleName}` : ""}
            </p>
            <ul className="mt-1 list-disc pl-5 text-slate-700">
              {preview.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="mt-2 text-slate-900">Étapes : {preview.steps.map(stepText).join(" → ")}</p>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
