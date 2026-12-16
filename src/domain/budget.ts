// Calcul du budget : effectué à un seul endroit, en centimes, devise par devise.

export type BudgetBasis = "global" | "par_eleve";
export type BudgetPayer = "etablissement" | "familles";

export type BudgetLineInput = {
  label: string;
  amount: number | null;
  currency: string;
  basis: BudgetBasis;
  payer: BudgetPayer;
};

export type CurrencyTotals = {
  currency: string;
  /** Part de l'établissement. */
  schoolCents: number;
  /** Part des familles (lignes par élève × effectif + lignes globales). */
  familiesCents: number;
  totalCents: number;
  /** Contribution demandée à chaque famille (lignes « par élève » uniquement). */
  familyPerStudentCents: number;
  /** Contribution des familles exprimée globalement (non ramenée à l'élève). */
  familyGlobalCents: number;
};

export type BudgetSummary = {
  totals: CurrencyTotals[];
  /** Vrai si un montant « par élève » ne peut pas être totalisé faute d'effectif. */
  incomplete: boolean;
};

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function computeBudget(lines: BudgetLineInput[], headcount: number | null): BudgetSummary {
  const byCurrency = new Map<string, CurrencyTotals>();
  let incomplete = false;

  for (const line of lines) {
    if (line.amount === null || !Number.isFinite(line.amount) || !line.currency) continue;
    let totals = byCurrency.get(line.currency);
    if (!totals) {
      totals = {
        currency: line.currency,
        schoolCents: 0,
        familiesCents: 0,
        totalCents: 0,
        familyPerStudentCents: 0,
        familyGlobalCents: 0,
      };
      byCurrency.set(line.currency, totals);
    }
    const unit = toCents(line.amount);
    let amount = unit;
    if (line.basis === "par_eleve") {
      if (headcount === null || headcount <= 0) {
        incomplete = true;
        amount = 0;
      } else {
        amount = unit * headcount;
      }
    }
    if (line.payer === "familles") {
      totals.familiesCents += amount;
      if (line.basis === "par_eleve") totals.familyPerStudentCents += unit;
      else totals.familyGlobalCents += unit;
    } else {
      totals.schoolCents += amount;
    }
    totals.totalCents = totals.schoolCents + totals.familiesCents;
  }

  const totals = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  return { totals, incomplete };
}

export function formatAmount(cents: number, currency: string): string {
  const value = cents / 100;
  const hasDecimals = cents % 100 !== 0;
  const number = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
  // Espace insécable fine remplacée par une espace simple pour les exports texte.
  return `${number.replace(/[  ]/g, " ")} ${currency}`;
}

// ── Section réservée au service financier ────────────────────────────────────

export type FinanceLineInput = {
  label: string;
  amount: number | null;
  currency: string;
  nature: "depense" | "recette";
  phase: "previsionnel" | "realise";
  payer: BudgetPayer;
};

export type FinanceTotals = {
  currency: string;
  phase: "previsionnel" | "realise";
  recettesCents: number;
  depensesCents: number;
  soldeCents: number;
};

export function computeFinance(lines: FinanceLineInput[]): FinanceTotals[] {
  const map = new Map<string, FinanceTotals>();
  for (const line of lines) {
    if (line.amount === null || !Number.isFinite(line.amount) || !line.currency) continue;
    const key = `${line.currency}|${line.phase}`;
    let t = map.get(key);
    if (!t) {
      t = { currency: line.currency, phase: line.phase, recettesCents: 0, depensesCents: 0, soldeCents: 0 };
      map.set(key, t);
    }
    if (line.nature === "recette") t.recettesCents += toCents(line.amount);
    else t.depensesCents += toCents(line.amount);
    t.soldeCents = t.recettesCents - t.depensesCents;
  }
  return [...map.values()].sort(
    (a, b) => a.currency.localeCompare(b.currency) || a.phase.localeCompare(b.phase),
  );
}
