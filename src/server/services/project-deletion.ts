// Suppression définitive d'une fiche action par l'administration locale.
//
// L'administrateur local ne lit pas le contenu des dossiers : il voit ici la
// liste minimale nécessaire pour reconnaître une fiche (intitulé, organisateur,
// statut, date) et peut la supprimer avec un motif. La suppression emporte tout
// le dossier ; sa trace reste dans le journal de l'établissement.

import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide } from "../errors";
import { notify } from "./notifications";
import { PROJECT_STATUS_LABELS, type ProjectStatus } from "@/domain/referentiel";

export const DELETION_REASON_MIN = 5;
export const DELETION_REASON_MAX = 500;

export type DeletableProject = {
  id: string;
  title: string;
  organizerName: string;
  status: ProjectStatus;
  statusLabel: string;
  /** Vrai si la fiche a déjà été déposée au moins une fois. */
  deposited: boolean;
  startDate: string | null;
  archived: boolean;
  updatedAt: Date;
};

/** Toutes les fiches de l'établissement, sans leur contenu. Administrateur local uniquement. */
export async function listDeletableProjects(db: Db, actor: Actor, search = ""): Promise<DeletableProject[]> {
  requireRole(actor, "admin");
  const rows = await db.query<{
    id: string;
    title: string;
    organizer_name: string;
    status: ProjectStatus;
    current_version: number;
    start_date: string | null;
    archived_at: Date | null;
    updated_at: Date;
  }>(
    `select p.id, p.title, m.display_name as organizer_name, p.status, p.current_version,
            to_char(p.start_date, 'YYYY-MM-DD') as start_date, p.archived_at, p.updated_at
       from projects p join memberships m on m.school_id = p.school_id and m.id = p.organizer_id
      where p.school_id = $1 and ($2 = '' or p.title ilike '%' || $2 || '%' or m.display_name ilike '%' || $2 || '%')
      order by p.updated_at desc
      limit 300`,
    [actor.schoolId, search.trim().slice(0, 100)],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    organizerName: r.organizer_name,
    status: r.status,
    statusLabel: PROJECT_STATUS_LABELS[r.status],
    deposited: r.current_version > 0,
    startDate: r.start_date,
    archived: r.archived_at !== null,
    updatedAt: r.updated_at,
  }));
}

/**
 * Supprime définitivement une fiche et tout son dossier (versions, visas,
 * budget, pièces, documents, tâches, bilan, médias, demandes de communication,
 * notifications). Réservé à l'administrateur local, motif obligatoire.
 * L'intitulé, le statut, l'organisateur et le motif sont consignés au journal
 * de l'établissement ; l'organisateur est prévenu.
 */
export async function deleteProject(db: Db, actor: Actor, projectId: string, reason: string): Promise<void> {
  requireRole(actor, "admin");
  const motif = reason.trim();
  if (motif.length < DELETION_REASON_MIN) throw invalide("Indiquez le motif de la suppression (5 caractères au moins).");
  if (motif.length > DELETION_REASON_MAX) throw invalide("Le motif est trop long (500 caractères au plus).");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw introuvable("Fiche introuvable.");

  const project = await db.maybeOne<{
    title: string;
    status: ProjectStatus;
    current_version: number;
    organizer_id: string;
    organizer_name: string;
  }>(
    `select p.title, p.status, p.current_version, p.organizer_id, m.display_name as organizer_name
       from projects p join memberships m on m.school_id = p.school_id and m.id = p.organizer_id
      where p.school_id = $1 and p.id = $2
        for update of p`,
    [actor.schoolId, projectId],
  );
  // Même réponse pour une fiche inexistante et pour celle d'un autre établissement.
  if (!project) throw introuvable("Fiche introuvable.");

  await db.query("delete from projects where school_id = $1 and id = $2", [actor.schoolId, projectId]);
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, 'fiche.suppression', 'project', $3, $4)`,
    [
      actor.schoolId,
      actor.userId,
      projectId,
      JSON.stringify({
        intitule: project.title,
        statut: PROJECT_STATUS_LABELS[project.status],
        version: project.current_version,
        organisateur: project.organizer_name,
        par: actor.displayName,
        motif,
      }),
    ],
  );
  if (project.organizer_id !== actor.memberId) {
    await notify(db, actor.schoolId, [project.organizer_id], {
      kind: "fiche_supprimee",
      projectId: null,
      title: `Fiche supprimée : ${project.title || "(sans titre)"}`,
      body: `${actor.displayName} (administration) a supprimé cette fiche. Motif : ${motif}`,
      href: "/fiches",
      dedupeKey: `fiche-supprimee:${projectId}`,
    });
  }
}

export type DeletionRecord = { at: Date; title: string; status: string; organizerName: string; by: string; reason: string };

/** Dernières suppressions consignées au journal de l'établissement. */
export async function listDeletions(db: Db, actor: Actor, limit = 30): Promise<DeletionRecord[]> {
  requireRole(actor, "admin");
  const rows = await db.query<{ created_at: Date; data: Record<string, unknown> }>(
    `select created_at, data from audit_log
      where school_id = $1 and action = 'fiche.suppression'
      order by created_at desc limit $2`,
    [actor.schoolId, limit],
  );
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  return rows.map((r) => ({
    at: r.created_at,
    title: str(r.data.intitule),
    status: str(r.data.statut),
    organizerName: str(r.data.organisateur),
    by: str(r.data.par),
    reason: str(r.data.motif),
  }));
}
