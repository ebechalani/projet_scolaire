// Périodes sensibles ou bloquées : paramétrage par l'administration,
// dérogations nominatives tracées, effet sur une fiche.

import { hasRole, requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide } from "../errors";
import { isIsoDate } from "@/domain/dates";
import { matchPeriods, type Period, type PeriodMatch } from "@/domain/periodes";
import { ACTION_TYPES, PERIOD_KINDS, type ActionType, type PeriodKind } from "@/domain/referentiel";

export type PeriodException = { id: string; memberId: string; memberName: string; reason: string; grantedByName: string; grantedAt: Date };
export type PeriodItem = Period & { exceptions: PeriodException[] };

type PeriodRow = {
  id: string;
  label: string;
  kind: PeriodKind;
  start_date: string;
  end_date: string;
  reason: string;
  level_ids: string[];
  action_types: ActionType[];
};

const toPeriod = (r: PeriodRow): Period => ({
  id: r.id,
  label: r.label,
  kind: r.kind,
  startDate: r.start_date,
  endDate: r.end_date,
  reason: r.reason,
  levelIds: r.level_ids,
  actionTypes: r.action_types,
});

/** Périodes qui recouvrent un intervalle (toutes si aucun intervalle n'est donné). */
export async function listPeriods(db: Db, actor: Actor, range?: { from: string; to: string }): Promise<Period[]> {
  const rows = await db.query<PeriodRow>(
    `select id, label, kind, start_date, end_date, reason, level_ids, action_types
       from calendar_periods
      where school_id = $1 and ($2::date is null or (start_date <= $3::date and end_date >= $2::date))
      order by start_date, label`,
    [actor.schoolId, range?.from ?? null, range?.to ?? null],
  );
  return rows.map(toPeriod);
}

/** Paramétrage complet, avec les dérogations : réservé à l'administrateur local. */
export async function listPeriodsWithExceptions(db: Db, actor: Actor): Promise<PeriodItem[]> {
  requireRole(actor, "admin");
  const periods = await listPeriods(db, actor);
  const exceptions = await db.query<{
    id: string;
    period_id: string;
    member_id: string;
    member_name: string;
    reason: string;
    granted_by_name: string;
    granted_at: Date;
  }>(
    `select e.id, e.period_id, e.member_id, m.display_name as member_name, e.reason, e.granted_by_name, e.granted_at
       from calendar_period_exceptions e join memberships m on m.id = e.member_id
      where e.school_id = $1 order by e.granted_at`,
    [actor.schoolId],
  );
  return periods.map((p) => ({
    ...p,
    exceptions: exceptions
      .filter((e) => e.period_id === p.id)
      .map((e) => ({ id: e.id, memberId: e.member_id, memberName: e.member_name, reason: e.reason, grantedByName: e.granted_by_name, grantedAt: e.granted_at })),
  }));
}

async function audit(db: Db, actor: Actor, action: string, targetId: string, data: unknown): Promise<void> {
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, $3, 'calendar_period', $4, $5)`,
    [actor.schoolId, actor.userId, action, targetId, JSON.stringify(data)],
  );
}

export type PeriodInput = {
  id?: string | null;
  label: string;
  kind: string;
  startDate: string;
  endDate: string;
  reason: string;
  levelIds?: string[];
  actionTypes?: string[];
};

export async function savePeriod(db: Db, actor: Actor, input: PeriodInput): Promise<string> {
  requireRole(actor, "admin");
  const label = input.label.trim().slice(0, 150);
  const reason = input.reason.trim().slice(0, 1000);
  if (label.length < 2) throw invalide("Donnez un nom à la période.");
  if (!(PERIOD_KINDS as readonly string[]).includes(input.kind)) throw invalide("Choisissez « sensible » ou « bloquée ».");
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate)) throw invalide("Indiquez les dates de début et de fin.");
  if (input.endDate < input.startDate) throw invalide("La date de fin précède la date de début.");
  if (reason.length < 3) throw invalide("Le motif de la période est obligatoire : il est affiché aux enseignants.");
  const actionTypes = [...new Set((input.actionTypes ?? []).filter((t) => (ACTION_TYPES as readonly string[]).includes(t)))];
  const levels = await db.query<{ id: string }>("select id from levels where school_id = $1 and id = any($2)", [
    actor.schoolId,
    (input.levelIds ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
  ]);
  const levelIds = levels.map((l) => l.id);
  const data = { label, kind: input.kind, du: input.startDate, au: input.endDate, niveaux: levelIds.length, types: actionTypes };

  if (input.id) {
    const rows = await db.query(
      `update calendar_periods
          set label = $3, kind = $4, start_date = $5, end_date = $6, reason = $7, level_ids = $8, action_types = $9, updated_at = now()
        where school_id = $1 and id = $2 returning id`,
      [actor.schoolId, input.id, label, input.kind, input.startDate, input.endDate, reason, levelIds, actionTypes],
    );
    if (rows.length === 0) throw introuvable("Période introuvable.");
    await audit(db, actor, "periode_modifiee", input.id, data);
    return input.id;
  }
  const row = await db.one<{ id: string }>(
    `insert into calendar_periods (school_id, label, kind, start_date, end_date, reason, level_ids, action_types, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [actor.schoolId, label, input.kind, input.startDate, input.endDate, reason, levelIds, actionTypes, actor.memberId],
  );
  await audit(db, actor, "periode_creee", row.id, data);
  return row.id;
}

export async function deletePeriod(db: Db, actor: Actor, id: string): Promise<void> {
  requireRole(actor, "admin");
  const rows = await db.query<{ label: string }>("delete from calendar_periods where school_id = $1 and id = $2 returning label", [
    actor.schoolId,
    id,
  ]);
  if (rows.length > 0) await audit(db, actor, "periode_supprimee", id, { label: rows[0].label });
}

/** Dérogation nominative : motivée, accordée par l'administrateur local, journalisée. */
export async function grantException(db: Db, actor: Actor, input: { periodId: string; memberId: string; reason: string }): Promise<void> {
  requireRole(actor, "admin");
  const reason = input.reason.trim().slice(0, 1000);
  if (reason.length < 3) throw invalide("Le motif de la dérogation est obligatoire.");
  const period = await db.maybeOne<{ label: string }>("select label from calendar_periods where school_id = $1 and id = $2", [
    actor.schoolId,
    input.periodId,
  ]);
  if (!period) throw introuvable("Période introuvable.");
  const member = await db.maybeOne<{ display_name: string }>(
    "select display_name from memberships where school_id = $1 and id = $2 and status <> 'desactive'",
    [actor.schoolId, input.memberId],
  );
  if (!member) throw invalide("La personne choisie n'est pas membre de l'établissement.");
  await db.query(
    `insert into calendar_period_exceptions (school_id, period_id, member_id, reason, granted_by, granted_by_name)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (period_id, member_id) do update set reason = excluded.reason, granted_by = excluded.granted_by,
       granted_by_name = excluded.granted_by_name, granted_at = now()`,
    [actor.schoolId, input.periodId, input.memberId, reason, actor.memberId, actor.displayName],
  );
  await audit(db, actor, "derogation_accordee", input.periodId, { periode: period.label, membre: member.display_name, motif: reason });
}

export async function revokeException(db: Db, actor: Actor, exceptionId: string): Promise<void> {
  requireRole(actor, "admin");
  const rows = await db.query<{ period_id: string; member_id: string }>(
    "delete from calendar_period_exceptions where school_id = $1 and id = $2 returning period_id, member_id",
    [actor.schoolId, exceptionId],
  );
  if (rows.length > 0) await audit(db, actor, "derogation_retiree", rows[0].period_id, { membre: rows[0].member_id });
}

// ── Effet sur une fiche ──────────────────────────────────────────────────────

export type PeriodAlert = PeriodMatch & {
  /** Dérogation nominative dont bénéficie l'organisateur ou le membre de l'équipe connecté. */
  exception: { memberName: string; reason: string; grantedByName: string } | null;
  /** Vrai si le dépôt est empêché (blocage sans dérogation). */
  blocking: boolean;
};

export async function findPeriodAlerts(
  db: Db,
  actor: Actor,
  project: {
    /** Personnes dont une dérogation nominative vaut pour cette fiche (organisateur, déposant). */
    beneficiaryIds: string[];
    startDate: string | null;
    endDate: string | null;
    actionType: ActionType | null;
    levelIds: string[];
  },
): Promise<PeriodAlert[]> {
  if (!project.startDate) return [];
  const end = project.endDate && project.endDate >= project.startDate ? project.endDate : project.startDate;
  const periods = await listPeriods(db, actor, { from: project.startDate, to: end });
  const matches = matchPeriods(periods, project);
  if (matches.length === 0) return [];
  const exceptions = await db.query<{ period_id: string; member_name: string; reason: string; granted_by_name: string }>(
    `select e.period_id, m.display_name as member_name, e.reason, e.granted_by_name
       from calendar_period_exceptions e join memberships m on m.id = e.member_id
      where e.school_id = $1 and e.period_id = any($2) and e.member_id = any($3)`,
    [actor.schoolId, matches.map((m) => m.period.id), project.beneficiaryIds],
  );
  return matches.map((match) => {
    const e = exceptions.find((x) => x.period_id === match.period.id) ?? null;
    return {
      ...match,
      exception: e ? { memberName: e.member_name, reason: e.reason, grantedByName: e.granted_by_name } : null,
      blocking: match.effect === "blocage" && e === null,
    };
  });
}

export function canManagePeriods(actor: Actor): boolean {
  return hasRole(actor, "admin");
}
