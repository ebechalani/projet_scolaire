// Archivage par année scolaire. L'administrateur local archive les dossiers
// clos d'une année : ils quittent les listes courantes, restent consultables
// dans « Archives » par les personnes qui y avaient accès, et deviennent non
// modifiables. L'opération est réversible et journalisée. L'administrateur ne
// voit ici que des nombres, jamais le contenu des dossiers.

import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable } from "../errors";

export type YearArchive = {
  yearId: string;
  /** Dossiers encore ouverts (brouillons, fiches en cours ou validées non réalisées). */
  open: number;
  /** Dossiers clos (réalisés, annulés, refusés) pas encore archivés. */
  closed: number;
  archived: number;
};

const CLOSED = "('realisee', 'annulee', 'refusee')";

export async function listYearArchives(db: Db, actor: Actor): Promise<YearArchive[]> {
  requireRole(actor, "admin");
  const rows = await db.query<{ year_id: string; open: string; closed: string; archived: string }>(
    `select school_year_id as year_id,
            count(*) filter (where archived_at is null and status not in ${CLOSED}) as open,
            count(*) filter (where archived_at is null and status in ${CLOSED}) as closed,
            count(*) filter (where archived_at is not null) as archived
       from projects where school_id = $1 and school_year_id is not null
      group by school_year_id`,
    [actor.schoolId],
  );
  return rows.map((r) => ({ yearId: r.year_id, open: Number(r.open), closed: Number(r.closed), archived: Number(r.archived) }));
}

async function yearLabel(db: Db, actor: Actor, yearId: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(yearId)) throw introuvable("Année scolaire introuvable.");
  const year = await db.maybeOne<{ label: string }>("select label from school_years where school_id = $1 and id = $2", [actor.schoolId, yearId]);
  if (!year) throw introuvable("Année scolaire introuvable.");
  return year.label;
}

async function audit(db: Db, actor: Actor, action: string, yearId: string, data: Record<string, unknown>): Promise<void> {
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, $3, 'school_year', $4, $5)`,
    [actor.schoolId, actor.userId, action, yearId, JSON.stringify(data)],
  );
}

/** Archive les dossiers clos de l'année. Les dossiers encore ouverts ne sont pas touchés. */
export async function archiveYear(db: Db, actor: Actor, yearId: string): Promise<number> {
  requireRole(actor, "admin");
  const label = await yearLabel(db, actor, yearId);
  const rows = await db.query(
    `update projects set archived_at = now()
      where school_id = $1 and school_year_id = $2 and archived_at is null and status in ${CLOSED}
      returning id`,
    [actor.schoolId, yearId],
  );
  await audit(db, actor, "annee.archivage", yearId, { annee: label, dossiers: rows.length });
  return rows.length;
}

export async function unarchiveYear(db: Db, actor: Actor, yearId: string): Promise<number> {
  requireRole(actor, "admin");
  const label = await yearLabel(db, actor, yearId);
  const rows = await db.query(
    "update projects set archived_at = null where school_id = $1 and school_year_id = $2 and archived_at is not null returning id",
    [actor.schoolId, yearId],
  );
  await audit(db, actor, "annee.desarchivage", yearId, { annee: label, dossiers: rows.length });
  return rows.length;
}
