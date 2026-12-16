// Périodes sensibles ou bloquées du calendrier : portée et effet sur une fiche.

import type { ActionType, PeriodKind } from "./referentiel";

export type Period = {
  id: string;
  label: string;
  kind: PeriodKind;
  startDate: string;
  endDate: string;
  reason: string;
  /** Vide = tous les niveaux. */
  levelIds: string[];
  /** Vide = tous les types d'action. */
  actionTypes: ActionType[];
};

export type PeriodTarget = {
  startDate: string | null;
  endDate: string | null;
  actionType: ActionType | null;
  /** Niveaux des classes concernées (vide si la fiche ne désigne que des groupes). */
  levelIds: string[];
};

export type PeriodEffect = "alerte" | "blocage";

export type PeriodMatch = {
  period: Period;
  effect: PeriodEffect;
  /** Précision affichée quand la portée n'a pas pu être vérifiée complètement. */
  note: string | null;
};

/**
 * Une période ne concerne une fiche que si les dates se recouvrent ET si sa
 * portée (niveaux, types) correspond. Une semaine d'examens de terminale ne
 * bloque donc pas une intervention en sixième.
 */
export function matchPeriod(period: Period, target: PeriodTarget): PeriodMatch | null {
  if (!target.startDate) return null;
  const end = target.endDate && target.endDate >= target.startDate ? target.endDate : target.startDate;
  if (target.startDate > period.endDate || end < period.startDate) return null;

  if (period.actionTypes.length > 0) {
    // Type non encore choisi : on ne peut pas affirmer que la période s'applique.
    if (!target.actionType || !period.actionTypes.includes(target.actionType)) return null;
  }

  let note: string | null = null;
  let effect: PeriodEffect = period.kind === "bloquee" ? "blocage" : "alerte";
  if (period.levelIds.length > 0) {
    if (target.levelIds.length === 0) {
      // Public désigné sans classe : la portée par niveau ne peut pas être vérifiée.
      effect = "alerte";
      note = "Cette période concerne certains niveaux ; la fiche ne désigne aucune classe, vérifiez qu'elle n'est pas concernée.";
    } else if (!target.levelIds.some((id) => period.levelIds.includes(id))) {
      return null;
    }
  }
  return { period, effect, note };
}

export function matchPeriods(periods: Period[], target: PeriodTarget): PeriodMatch[] {
  const matches: PeriodMatch[] = [];
  for (const period of periods) {
    const match = matchPeriod(period, target);
    if (match) matches.push(match);
  }
  return matches.sort((a, b) => (a.effect === b.effect ? a.period.startDate.localeCompare(b.period.startDate) : a.effect === "blocage" ? -1 : 1));
}

/** Les jours d'une période qui tombent dans l'intervalle affiché. */
export function periodCoversDay(period: Pick<Period, "startDate" | "endDate">, day: string): boolean {
  return day >= period.startDate && day <= period.endDate;
}
