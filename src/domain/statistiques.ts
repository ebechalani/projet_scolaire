// Statistiques : calculées en un seul endroit, à partir des fiches déposées
// auxquelles la personne a accès. Aucun chiffre n'est estimé ni extrapolé.

import { formatAmount, type BudgetSummary } from "./budget";
import { formatDateShort } from "./dates";
import {
  ACTION_TYPE_LABELS,
  ACTION_TYPES,
  FORMATION_LABELS,
  FORMATIONS,
  ODD,
  PROJECT_STATUS_LABELS,
  type ActionType,
  type BudgetStatus,
  type Formation,
  type ProjectStatus,
} from "./referentiel";

export type StatPerson = { id: string; name: string };
export type StatRef = { id: string; label: string };

/** Une fiche déposée, avec ce qu'il faut pour la compter. */
export type StatProject = {
  id: string;
  title: string;
  actionType: ActionType | null;
  status: ProjectStatus;
  yearLabel: string | null;
  startDate: string | null;
  endDate: string | null;
  organizer: StatPerson;
  coorganizers: StatPerson[];
  classNames: string[];
  levels: StatRef[];
  cycles: StatRef[];
  disciplines: StatRef[];
  axes: StatRef[];
  paths: StatRef[];
  odd: number[];
  formation: Formation;
  headcount: number | null;
  budgetStatus: BudgetStatus;
  /** Budget prévisionnel exprimé par l'organisateur. */
  budget: BudgetSummary;
  /** Dépenses réalisées saisies par le service financier, en centimes. */
  realized: { currency: string; schoolCents: number; familiesCents: number }[];
  firstSubmittedAt: Date | null;
  /** Première décision finale (dernier visa ou refus). */
  firstDecisionAt: Date | null;
  review: { participants: number | null; hasIndicator: boolean } | null;
  archived: boolean;
};

export type Stage = "validee" | "realisee" | "en_cours" | "refusee" | "annulee";

/** Où en est une fiche déposée. Une fiche réalisée a nécessairement été validée. */
export function stageOf(status: ProjectStatus): Stage {
  if (status === "realisee") return "realisee";
  if (status === "validee") return "validee";
  if (status === "refusee") return "refusee";
  if (status === "annulee") return "annulee";
  return "en_cours";
}

export type Breakdown = { key: string; label: string; proposed: number; validated: number; realized: number };

export type CostTotals = { schoolCents: number; familiesCents: number; totalCents: number };
export type CostLine = { currency: string; proposed: CostTotals; validated: CostTotals; realized: CostTotals };

export type Stats = {
  /** Actions proposées : fiches déposées au moins une fois, comptées une seule fois chacune. */
  proposed: number;
  /** Fiches ayant obtenu tous leurs visas, réalisées comprises. */
  validated: number;
  realized: number;
  pending: number;
  refused: number;
  cancelled: number;
  headcountRealized: number;
  byType: Breakdown[];
  byCycle: Breakdown[];
  byLevel: Breakdown[];
  byMonth: Breakdown[];
  byTeacher: Breakdown[];
  byDiscipline: Breakdown[];
  byAxis: Breakdown[];
  byPath: Breakdown[];
  byOdd: Breakdown[];
  byFormation: Breakdown[];
  /** Coûts prévisionnels (budget de l'organisateur), devise par devise. */
  costs: CostLine[];
  /** Dépenses réalisées saisies par le service financier, devise par devise. */
  realizedSpending: { currency: string; schoolCents: number; familiesCents: number; totalCents: number; projects: number }[];
  budget: { free: number; costed: number; unknown: number; incomplete: number };
  /** Durée entre le premier dépôt et la première décision finale. */
  delay: { count: number; averageDays: number; medianDays: number; maxDays: number } | null;
  reviews: { count: number; participants: number; withParticipants: number; withIndicator: number };
};

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function monthLabel(key: string): string {
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

function emptyCost(): CostTotals {
  return { schoolCents: 0, familiesCents: 0, totalCents: 0 };
}

class Counter {
  private readonly map = new Map<string, Breakdown>();
  add(key: string, label: string, stage: Stage): void {
    let line = this.map.get(key);
    if (!line) {
      line = { key, label, proposed: 0, validated: 0, realized: 0 };
      this.map.set(key, line);
    }
    line.proposed += 1;
    if (stage === "validee" || stage === "realisee") line.validated += 1;
    if (stage === "realisee") line.realized += 1;
  }
  /** Lignes triées ; `order` impose un ordre fixe, sinon du plus fréquent au moins fréquent. */
  list(order?: string[]): Breakdown[] {
    const lines = [...this.map.values()];
    if (order) return lines.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    return lines.sort((a, b) => b.proposed - a.proposed || a.label.localeCompare(b.label, "fr"));
  }
}

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, (to.getTime() - from.getTime()) / 86_400_000);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeStats(projects: StatProject[]): Stats {
  const byType = new Counter();
  const byCycle = new Counter();
  const byLevel = new Counter();
  const byMonth = new Counter();
  const byTeacher = new Counter();
  const byDiscipline = new Counter();
  const byAxis = new Counter();
  const byPath = new Counter();
  const byOdd = new Counter();
  const byFormation = new Counter();
  const costs = new Map<string, CostLine>();
  const spending = new Map<string, Stats["realizedSpending"][number]>();
  const delays: number[] = [];
  const stats: Stats = {
    proposed: 0, validated: 0, realized: 0, pending: 0, refused: 0, cancelled: 0, headcountRealized: 0,
    byType: [], byCycle: [], byLevel: [], byMonth: [], byTeacher: [], byDiscipline: [], byAxis: [], byPath: [], byOdd: [], byFormation: [],
    costs: [], realizedSpending: [],
    budget: { free: 0, costed: 0, unknown: 0, incomplete: 0 },
    delay: null,
    reviews: { count: 0, participants: 0, withParticipants: 0, withIndicator: 0 },
  };
  // Garde-fou : une même fiche n'est jamais comptée deux fois.
  const seen = new Set<string>();

  for (const p of projects) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const stage = stageOf(p.status);
    const isValidated = stage === "validee" || stage === "realisee";
    stats.proposed += 1;
    if (isValidated) stats.validated += 1;
    if (stage === "realisee") {
      stats.realized += 1;
      stats.headcountRealized += p.headcount ?? 0;
    }
    if (stage === "en_cours") stats.pending += 1;
    if (stage === "refusee") stats.refused += 1;
    if (stage === "annulee") stats.cancelled += 1;

    byType.add(p.actionType ?? "", p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "Type non précisé", stage);
    for (const c of p.cycles) byCycle.add(c.id, c.label, stage);
    for (const l of p.levels) byLevel.add(l.id, l.label, stage);
    if (p.startDate) byMonth.add(p.startDate.slice(0, 7), monthLabel(p.startDate.slice(0, 7)), stage);
    // Une action portée par plusieurs enseignants figure sur la ligne de chacun.
    const team = new Map<string, string>([[p.organizer.id, p.organizer.name], ...p.coorganizers.map((c) => [c.id, c.name] as [string, string])]);
    for (const [id, name] of team) byTeacher.add(id, name, stage);
    for (const d of p.disciplines) byDiscipline.add(d.id, d.label, stage);
    for (const a of p.axes) byAxis.add(a.id, a.label, stage);
    for (const pa of p.paths) byPath.add(pa.id, pa.label, stage);
    for (const n of new Set(p.odd)) {
      const label = ODD.find((o) => o.n === n)?.label;
      if (label) byOdd.add(String(n).padStart(2, "0"), `${n}. ${label}`, stage);
    }
    byFormation.add(p.formation, FORMATION_LABELS[p.formation], stage);

    if (p.budgetStatus === "gratuit") stats.budget.free += 1;
    else if (p.budgetStatus === "chiffre") stats.budget.costed += 1;
    else stats.budget.unknown += 1;
    if (p.budgetStatus === "chiffre") {
      if (p.budget.incomplete) stats.budget.incomplete += 1;
      // Une action refusée ou annulée ne pèse pas dans les coûts.
      if (stage !== "refusee" && stage !== "annulee") {
        for (const t of p.budget.totals) {
          let line = costs.get(t.currency);
          if (!line) {
            line = { currency: t.currency, proposed: emptyCost(), validated: emptyCost(), realized: emptyCost() };
            costs.set(t.currency, line);
          }
          const targets = [line.proposed, ...(isValidated ? [line.validated] : []), ...(stage === "realisee" ? [line.realized] : [])];
          for (const target of targets) {
            target.schoolCents += t.schoolCents;
            target.familiesCents += t.familiesCents;
            target.totalCents += t.totalCents;
          }
        }
      }
    }
    const currencies = new Set<string>();
    for (const r of p.realized) {
      let line = spending.get(r.currency);
      if (!line) {
        line = { currency: r.currency, schoolCents: 0, familiesCents: 0, totalCents: 0, projects: 0 };
        spending.set(r.currency, line);
      }
      line.schoolCents += r.schoolCents;
      line.familiesCents += r.familiesCents;
      line.totalCents += r.schoolCents + r.familiesCents;
      if (!currencies.has(r.currency)) {
        currencies.add(r.currency);
        line.projects += 1;
      }
    }

    if (p.firstSubmittedAt && p.firstDecisionAt) delays.push(daysBetween(p.firstSubmittedAt, p.firstDecisionAt));
    if (p.review) {
      stats.reviews.count += 1;
      if (p.review.participants !== null) {
        stats.reviews.participants += p.review.participants;
        stats.reviews.withParticipants += 1;
      }
      if (p.review.hasIndicator) stats.reviews.withIndicator += 1;
    }
  }

  stats.byType = byType.list([...ACTION_TYPES, ""]);
  stats.byCycle = byCycle.list();
  stats.byLevel = byLevel.list();
  stats.byMonth = byMonth.list().sort((a, b) => a.key.localeCompare(b.key));
  stats.byTeacher = byTeacher.list();
  stats.byDiscipline = byDiscipline.list();
  stats.byAxis = byAxis.list();
  stats.byPath = byPath.list();
  stats.byOdd = byOdd.list().sort((a, b) => a.key.localeCompare(b.key));
  stats.byFormation = byFormation.list([...FORMATIONS]);
  stats.costs = [...costs.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  stats.realizedSpending = [...spending.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  if (delays.length > 0) {
    const sorted = [...delays].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    stats.delay = {
      count: sorted.length,
      averageDays: round1(sorted.reduce((sum, d) => sum + d, 0) / sorted.length),
      medianDays: round1(median),
      maxDays: round1(sorted[sorted.length - 1]),
    };
  }
  return stats;
}

// ── Détail des fiches (tableau et export CSV) ────────────────────────────────

export function decisionDelayDays(p: StatProject): number | null {
  return p.firstSubmittedAt && p.firstDecisionAt ? round1(daysBetween(p.firstSubmittedAt, p.firstDecisionAt)) : null;
}

/** Devises présentes dans les budgets chiffrés, pour les colonnes de l'export. */
export function currenciesOf(projects: StatProject[]): string[] {
  const set = new Set<string>();
  for (const p of projects) if (p.budgetStatus === "chiffre") for (const t of p.budget.totals) set.add(t.currency);
  return [...set].sort();
}

export function detailHeaders(currencies: string[]): string[] {
  return [
    "Intitulé", "Type d'action", "Statut", "Année scolaire", "Début", "Fin", "Organisateur", "Coorganisateurs",
    "Cycles", "Niveaux", "Classes", "Effectif prévisionnel", "Disciplines", "Axes du projet d'établissement",
    "Parcours", "ODD", "Formation", "Budget",
    ...currencies.flatMap((c) => [`Part de l'établissement (${c})`, `Part des familles (${c})`, `Coût total (${c})`]),
    "Premier dépôt", "Première décision", "Délai de décision (jours)", "Réalisée", "Participants (bilan)", "Archivée",
  ];
}

const BUDGET_SHORT: Record<BudgetStatus, string> = {
  non_renseigne: "Non renseigné",
  gratuit: "Gratuit",
  chiffre: "Chiffré",
  inconnu: "Montant inconnu",
};

export function detailRow(p: StatProject, currencies: string[], instant: (d: Date) => string): (string | number | null)[] {
  const join = (items: { label: string }[]) => items.map((i) => i.label).join(", ");
  const amount = (cents: number) => Number((cents / 100).toFixed(2));
  return [
    p.title,
    p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "",
    PROJECT_STATUS_LABELS[p.status],
    p.yearLabel ?? "",
    p.startDate ? formatDateShort(p.startDate) : "",
    p.endDate ? formatDateShort(p.endDate) : "",
    p.organizer.name,
    p.coorganizers.map((c) => c.name).join(", "),
    join(p.cycles),
    join(p.levels),
    p.classNames.join(", "),
    p.headcount,
    join(p.disciplines),
    join(p.axes),
    join(p.paths),
    [...p.odd].sort((a, b) => a - b).join(", "),
    FORMATION_LABELS[p.formation],
    BUDGET_SHORT[p.budgetStatus],
    ...currencies.flatMap((c) => {
      const t = p.budgetStatus === "chiffre" ? p.budget.totals.find((x) => x.currency === c) : undefined;
      return t ? [amount(t.schoolCents), amount(t.familiesCents), amount(t.totalCents)] : [null, null, null];
    }),
    p.firstSubmittedAt ? instant(p.firstSubmittedAt) : "",
    p.firstDecisionAt ? instant(p.firstDecisionAt) : "",
    decisionDelayDays(p),
    p.status === "realisee" ? "Oui" : "Non",
    p.review?.participants ?? null,
    p.archived ? "Oui" : "Non",
  ];
}

// ── Bilan annuel rédigé à partir des chiffres ────────────────────────────────

const plural = (n: number, singular: string, pluralForm: string) => `${n} ${n > 1 ? pluralForm : singular}`;
const number1 = (value: number) => String(value).replace(".", ",");

function topLines(lines: Breakdown[], limit = 5): string {
  return lines
    .slice(0, limit)
    .map((l) => `${l.label} (${l.proposed})`)
    .join(", ");
}

export type AnnualReport = { title: string; sections: { heading: string; paragraphs: string[] }[]; note: string };

/**
 * Rédige le bilan annuel. Chaque phrase reprend un chiffre calculé par
 * `computeStats` : aucun montant, aucune appréciation n'est ajouté.
 */
export function writeAnnualReport(input: {
  schoolName: string;
  yearLabel: string;
  stats: Stats;
  /** Périmètre lisible : « les fiches auxquelles … a accès ». */
  scope: string;
  today: string;
}): AnnualReport {
  const { stats: s } = input;
  const sections: AnnualReport["sections"] = [];

  if (s.proposed === 0) {
    sections.push({
      heading: "Vue d'ensemble",
      paragraphs: [`Aucune fiche action n'a été déposée pour l'année scolaire ${input.yearLabel} dans le périmètre retenu (${input.scope}).`],
    });
  } else {
    const overview = [
      `Pour l'année scolaire ${input.yearLabel}, ${plural(s.proposed, "action a été proposée", "actions ont été proposées")} (fiches déposées au moins une fois). ` +
        `${plural(s.validated, "a été validée", "ont été validées")}, dont ${plural(s.realized, "réalisée", "réalisées")} à ce jour.`,
    ];
    const others = [
      s.pending > 0 ? `${plural(s.pending, "fiche est encore en cours d'examen ou de correction", "fiches sont encore en cours d'examen ou de correction")}` : "",
      s.refused > 0 ? `${plural(s.refused, "a été refusée", "ont été refusées")}` : "",
      s.cancelled > 0 ? `${plural(s.cancelled, "a été annulée", "ont été annulées")}` : "",
    ].filter(Boolean);
    if (others.length > 0) overview.push(`${others.join(" ; ")}.`.replace(/^./, (c) => c.toUpperCase()));
    if (s.realized > 0 && s.headcountRealized > 0) {
      overview.push(`Les actions réalisées représentent ${plural(s.headcountRealized, "participation d'élève prévue", "participations d'élèves prévues")} (un même élève peut être compté dans plusieurs actions).`);
    }
    sections.push({ heading: "Vue d'ensemble", paragraphs: overview });

    const nature: string[] = [`Par type d'action : ${s.byType.map((l) => `${l.label} (${l.proposed})`).join(", ")}.`];
    if (s.byCycle.length > 0) nature.push(`Par cycle : ${s.byCycle.map((l) => `${l.label} (${l.proposed})`).join(", ")}. Une action qui concerne plusieurs cycles est comptée dans chacun.`);
    if (s.byDiscipline.length > 0) nature.push(`Disciplines les plus représentées : ${topLines(s.byDiscipline)}.`);
    sections.push({ heading: "Nature des actions et publics", paragraphs: nature });

    const projectLines: string[] = [];
    if (s.byAxis.length > 0) projectLines.push(`Axes du projet d'établissement : ${topLines(s.byAxis, 8)}.`);
    if (s.byPath.length > 0) projectLines.push(`Parcours éducatifs : ${topLines(s.byPath, 8)}.`);
    if (s.byOdd.length > 0) projectLines.push(`Objectifs de développement durable : ${[...s.byOdd].sort((a, b) => b.proposed - a.proposed).slice(0, 5).map((l) => `${l.label} (${l.proposed})`).join(", ")}.`);
    const trained = s.byFormation.find((l) => l.key === "suivie")?.proposed ?? 0;
    const toTrain = s.byFormation.find((l) => l.key === "a_prevoir")?.proposed ?? 0;
    if (trained + toTrain > 0) projectLines.push(`Formation liée au projet : suivie pour ${plural(trained, "action", "actions")}, à prévoir pour ${plural(toTrain, "action", "actions")}.`);
    if (projectLines.length > 0) sections.push({ heading: "Lien avec le projet d'établissement", paragraphs: projectLines });

    const costs: string[] = [];
    for (const c of s.costs) {
      costs.push(
        `En ${c.currency}, le coût prévisionnel des actions validées s'élève à ${formatAmount(c.validated.totalCents, c.currency)}, dont ${formatAmount(c.validated.schoolCents, c.currency)} à la charge de l'établissement et ${formatAmount(c.validated.familiesCents, c.currency)} à la charge des familles. ` +
          `Pour les seules actions réalisées : ${formatAmount(c.realized.totalCents, c.currency)} (établissement ${formatAmount(c.realized.schoolCents, c.currency)}, familles ${formatAmount(c.realized.familiesCents, c.currency)}).`,
      );
    }
    for (const r of s.realizedSpending) {
      costs.push(`Dépenses réalisées saisies par le service financier en ${r.currency} : ${formatAmount(r.totalCents, r.currency)} pour ${plural(r.projects, "action", "actions")} (établissement ${formatAmount(r.schoolCents, r.currency)}, familles ${formatAmount(r.familiesCents, r.currency)}).`);
    }
    const budgetFacts = [
      `${plural(s.budget.free, "action gratuite", "actions gratuites")}`,
      `${plural(s.budget.costed, "action au budget chiffré", "actions au budget chiffré")}`,
      ...(s.budget.unknown > 0 ? [`${plural(s.budget.unknown, "action dont le montant n'est pas connu", "actions dont le montant n'est pas connu")} (non comptées dans les coûts)`] : []),
    ];
    costs.push(`Répartition : ${budgetFacts.join(", ")}.`);
    if (s.costs.length > 1) costs.push("Les montants exprimés dans des devises différentes ne sont pas additionnés.");
    if (s.budget.incomplete > 0) costs.push(`${plural(s.budget.incomplete, "budget comporte", "budgets comportent")} un montant par élève sans effectif : il n'a pas pu être totalisé.`);
    sections.push({ heading: "Coûts", paragraphs: costs });

    const follow: string[] = [];
    if (s.delay) {
      follow.push(
        `Entre le premier dépôt d'une fiche et la décision finale, il s'est écoulé en moyenne ${number1(s.delay.averageDays)} jour${s.delay.averageDays >= 2 ? "s" : ""} (médiane : ${number1(s.delay.medianDays)} ; délai le plus long : ${number1(s.delay.maxDays)}), sur ${plural(s.delay.count, "dossier décidé", "dossiers décidés")}.`,
      );
    }
    if (s.reviews.count > 0) {
      follow.push(
        `${plural(s.reviews.count, "bilan a été renseigné", "bilans ont été renseignés")} après l'action` +
          (s.reviews.withParticipants > 0 ? ` ; ${s.reviews.withParticipants > 1 ? "ils totalisent" : "il indique"} ${plural(s.reviews.participants, "élève participant", "élèves participants")}` : "") +
          (s.reviews.withIndicator > 0 ? `, et ${plural(s.reviews.withIndicator, "bilan comporte", "bilans comportent")} un indicateur mesuré` : "") +
          ".",
      );
    } else if (s.realized > 0) {
      follow.push("Aucun bilan n'a encore été renseigné pour les actions réalisées (le bilan est facultatif).");
    }
    if (follow.length > 0) sections.push({ heading: "Délais et bilans", paragraphs: follow });
  }

  return {
    title: `Bilan annuel des actions — ${input.yearLabel}`,
    sections,
    note: `Bilan rédigé automatiquement, sans IA, le ${formatDateShort(input.today)}, à partir des chiffres de l'application. Périmètre : ${input.scope}. Les brouillons jamais déposés ne sont pas comptés ; une action portée par plusieurs enseignants est comptée une seule fois.`,
  };
}
