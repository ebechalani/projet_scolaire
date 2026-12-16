// Sélection du circuit de validation applicable à une fiche (logique pure).

import type { BudgetSummary } from "./budget";
import { formatAmount, toCents } from "./budget";
import type { ActionType, BudgetStatus, VisaRole } from "./referentiel";
import { ACTION_TYPE_LABELS } from "./referentiel";

export type RuleStep = {
  position: number;
  role: VisaRole | null;
  memberId: string | null;
  label: string;
};

export type Rule = {
  id: string;
  name: string;
  actionType: ActionType | null;
  cycleId: string | null;
  budgetMode: "indifferent" | "gratuit" | "montant";
  criterion: "cout_total" | "part_ecole" | null;
  currency: string | null;
  amountMin: number | null;
  amountMax: number | null;
  isDefault: boolean;
  active: boolean;
  steps: RuleStep[];
};

export type CircuitFacts = {
  actionType: ActionType;
  cycleIds: string[];
  budgetStatus: BudgetStatus;
  budget: BudgetSummary;
};

export type CircuitMode = "regle" | "defaut" | "examen_explicite";

export type CircuitSelection = {
  mode: CircuitMode;
  ruleId: string | null;
  ruleName: string;
  /** Explications lisibles : pourquoi ce circuit a été retenu. */
  reasons: string[];
  steps: RuleStep[];
};

export const CIRCUIT_MODE_LABELS: Record<CircuitMode, string> = {
  regle: "Règle de l'établissement",
  defaut: "Circuit par défaut",
  examen_explicite: "Examen explicite requis",
};

function specificity(rule: Rule): number {
  return (rule.actionType ? 4 : 0) + (rule.cycleId ? 2 : 0) + (rule.budgetMode !== "indifferent" ? 1 : 0);
}

function inRange(cents: number, rule: Rule): boolean {
  if (rule.amountMin !== null && cents < toCents(rule.amountMin)) return false;
  if (rule.amountMax !== null && cents >= toCents(rule.amountMax)) return false;
  return true;
}

export function describeRule(rule: Rule, cycleName?: string | null): string {
  const parts: string[] = [];
  parts.push(rule.actionType ? ACTION_TYPE_LABELS[rule.actionType] : "Tous les types d'action");
  if (rule.cycleId) parts.push(`cycle ${cycleName ?? "précisé"}`);
  if (rule.budgetMode === "gratuit") parts.push("action gratuite");
  if (rule.budgetMode === "montant" && rule.currency) {
    const crit = rule.criterion === "part_ecole" ? "part de l'école" : "coût total";
    const min = rule.amountMin !== null ? `à partir de ${formatAmount(toCents(rule.amountMin), rule.currency)}` : null;
    const max = rule.amountMax !== null ? `inférieur à ${formatAmount(toCents(rule.amountMax), rule.currency)}` : null;
    const bounds = [min, max].filter(Boolean).join(" et ") || `tout montant en ${rule.currency}`;
    parts.push(`${crit} ${bounds}`);
  }
  return parts.join(" · ");
}

export function selectCircuit(rules: Rule[], facts: CircuitFacts): CircuitSelection {
  const defaultRule = rules.find((r) => r.isDefault);
  if (!defaultRule || defaultRule.steps.length === 0) {
    throw new Error("Aucun circuit par défaut n'est configuré pour cet établissement.");
  }
  const fallback = (mode: CircuitMode, reasons: string[]): CircuitSelection => ({
    mode,
    ruleId: defaultRule.id,
    ruleName: defaultRule.name,
    reasons,
    steps: defaultRule.steps,
  });

  // Règles candidates d'après le type d'action et le cycle, sans regarder le budget.
  const candidates = rules.filter(
    (r) =>
      r.active &&
      !r.isDefault &&
      r.steps.length > 0 &&
      (r.actionType === null || r.actionType === facts.actionType) &&
      (r.cycleId === null || facts.cycleIds.includes(r.cycleId)),
  );
  if (candidates.length === 0) {
    return fallback("defaut", ["Aucune règle spécifique ne correspond à cette fiche."]);
  }

  const budgetSensitive = candidates.some((r) => r.budgetMode !== "indifferent");
  const totals = facts.budget.totals;

  if (budgetSensitive) {
    // Le budget doit permettre de trancher ; sinon, examen explicite.
    if (facts.budgetStatus === "inconnu" || facts.budgetStatus === "non_renseigne") {
      return fallback("examen_explicite", [
        "Le budget n'est pas encore chiffré : il ne permet pas de choisir une règle.",
      ]);
    }
    if (facts.budgetStatus === "chiffre") {
      if (facts.budget.incomplete || totals.length === 0) {
        return fallback("examen_explicite", [
          "Le budget est incomplet (montant par élève sans effectif, ou aucune ligne) : il ne permet pas de choisir une règle.",
        ]);
      }
      if (totals.length > 1) {
        return fallback("examen_explicite", [
          `Le budget mélange plusieurs devises (${totals.map((t) => t.currency).join(", ")}) : il ne permet pas de choisir une règle.`,
        ]);
      }
      const currency = totals[0].currency;
      const amountRules = candidates.filter((r) => r.budgetMode === "montant");
      if (amountRules.length > 0 && !amountRules.some((r) => r.currency === currency)) {
        return fallback("examen_explicite", [
          `Aucune règle de montant n'est définie en ${currency} pour ce type d'action.`,
        ]);
      }
    }
  }

  const matched = candidates.filter((r) => {
    if (r.budgetMode === "indifferent") return true;
    if (r.budgetMode === "gratuit") return facts.budgetStatus === "gratuit";
    if (facts.budgetStatus !== "chiffre" || totals.length !== 1) return false;
    const t = totals[0];
    if (r.currency !== t.currency) return false;
    return inRange(r.criterion === "part_ecole" ? t.schoolCents : t.totalCents, r);
  });

  if (matched.length === 0) {
    return fallback("defaut", ["Aucune règle spécifique ne correspond à cette fiche."]);
  }
  const best = Math.max(...matched.map(specificity));
  const winners = matched.filter((r) => specificity(r) === best);
  if (winners.length > 1) {
    return fallback("examen_explicite", [
      `Plusieurs règles s'appliquent sans priorité entre elles : ${winners.map((r) => `« ${r.name} »`).join(", ")}.`,
    ]);
  }
  const rule = winners[0];
  return {
    mode: "regle",
    ruleId: rule.id,
    ruleName: rule.name,
    reasons: [`Règle appliquée : « ${rule.name} ».`],
    steps: rule.steps,
  };
}

export type Ambiguity = { a: string; b: string; reason: string };

/** Repère les couples de règles qui peuvent s'appliquer ensemble sans priorité. */
export function findAmbiguities(rules: Rule[]): Ambiguity[] {
  const active = rules.filter((r) => r.active && !r.isDefault);
  const result: Ambiguity[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (specificity(a) !== specificity(b)) continue;
      if (a.actionType !== b.actionType) continue;
      if (a.cycleId !== b.cycleId) continue;
      let overlap = false;
      let reason = "";
      if (a.budgetMode === "indifferent" && b.budgetMode === "indifferent") {
        overlap = true;
        reason = "mêmes critères, sans condition de budget";
      } else if (a.budgetMode === "gratuit" && b.budgetMode === "gratuit") {
        overlap = true;
        reason = "toutes deux visent les actions gratuites";
      } else if (a.budgetMode === "montant" && b.budgetMode === "montant" && a.currency === b.currency) {
        if (a.criterion !== b.criterion) {
          overlap = true;
          reason = `critères différents (coût total / part de l'école) en ${a.currency} : les deux peuvent s'appliquer`;
        } else {
          const aMin = a.amountMin ?? -Infinity;
          const aMax = a.amountMax ?? Infinity;
          const bMin = b.amountMin ?? -Infinity;
          const bMax = b.amountMax ?? Infinity;
          if (aMin < bMax && bMin < aMax) {
            overlap = true;
            reason = `tranches de montant qui se recouvrent en ${a.currency}`;
          }
        }
      }
      if (overlap) result.push({ a: a.name, b: b.name, reason });
    }
  }
  return result;
}
