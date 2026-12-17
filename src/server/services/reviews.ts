// Bilan de l'action : court, facultatif, renseigné par l'équipe une fois la
// réalisation confirmée. La clôture du dossier n'en dépend jamais.

import type { Actor } from "../actor";
import type { Db } from "../db";
import { invalide, refuse } from "../errors";
import { listAttachments, type AttachmentItem } from "./attachments";
import { loadVisibleProject, logEvent, type Access, type LoadedProject } from "./projects";

export type Review = {
  participants: number | null;
  indicatorLabel: string;
  indicatorTarget: string;
  indicatorResult: string;
  observations: string;
  improvements: string;
  updatedByName: string;
  updatedAt: Date;
};

export type ReviewInput = {
  participants: number | null;
  indicatorLabel: string;
  indicatorTarget: string;
  indicatorResult: string;
  observations: string;
  improvements: string;
};

export type ReviewView = {
  review: Review | null;
  /** Le bilan s'ouvre une fois la réalisation confirmée. */
  open: boolean;
  canEdit: boolean;
  /** Comptes rendus de formation joints au bilan. */
  reports: AttachmentItem[];
};

function editable(project: LoadedProject, access: Access): boolean {
  return access.isTeam && project.core.status === "realisee" && project.core.archivedAt === null;
}

export async function getReview(db: Db, actor: Actor, projectId: string): Promise<ReviewView> {
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  const row = await db.maybeOne<{
    participants: number | null;
    indicator_label: string | null;
    indicator_target: string | null;
    indicator_result: string | null;
    observations: string | null;
    improvements: string | null;
    updated_by_name: string;
    updated_at: Date;
  }>(
    `select participants, indicator_label, indicator_target, indicator_result, observations, improvements,
            updated_by_name, updated_at
       from project_reviews where school_id = $1 and project_id = $2`,
    [actor.schoolId, projectId],
  );
  const pieces = await listAttachments(db, actor, projectId);
  return {
    review: row
      ? {
          participants: row.participants,
          indicatorLabel: row.indicator_label ?? "",
          indicatorTarget: row.indicator_target ?? "",
          indicatorResult: row.indicator_result ?? "",
          observations: row.observations ?? "",
          improvements: row.improvements ?? "",
          updatedByName: row.updated_by_name,
          updatedAt: row.updated_at,
        }
      : null,
    open: project.core.status === "realisee",
    canEdit: editable(project, access),
    reports: pieces.filter((p) => p.category === "compte_rendu_formation"),
  };
}

/** Enregistre le bilan. Tous les champs sont facultatifs, mais un bilan vide n'est pas enregistré. */
export async function saveReview(db: Db, actor: Actor, projectId: string, input: ReviewInput): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut renseigner le bilan.");
  if (project.core.status !== "realisee") throw refuse("Le bilan se renseigne une fois la réalisation de l'action confirmée.");

  const participants = input.participants;
  if (participants !== null && (!Number.isInteger(participants) || participants < 0 || participants > 100000)) {
    throw invalide("Le nombre de participants doit être un nombre entier positif.");
  }
  const clean = (value: string, max: number) => value.trim().slice(0, max);
  const data = {
    indicatorLabel: clean(input.indicatorLabel, 300),
    indicatorTarget: clean(input.indicatorTarget, 200),
    indicatorResult: clean(input.indicatorResult, 200),
    observations: clean(input.observations, 6000),
    improvements: clean(input.improvements, 6000),
  };
  if ((data.indicatorTarget || data.indicatorResult) && !data.indicatorLabel) {
    throw invalide("Nommez l'indicateur dont vous indiquez la valeur.");
  }
  if (participants === null && Object.values(data).every((v) => v === "")) {
    throw invalide("Le bilan est vide : renseignez au moins une rubrique, ou laissez-le de côté (il est facultatif).");
  }
  const existing = await db.maybeOne("select 1 from project_reviews where project_id = $1", [projectId]);
  await db.query(
    `insert into project_reviews (school_id, project_id, participants, indicator_label, indicator_target, indicator_result,
                                  observations, improvements, updated_by, updated_by_name)
     values ($1, $2, $3, nullif($4, ''), nullif($5, ''), nullif($6, ''), nullif($7, ''), nullif($8, ''), $9, $10)
     on conflict (project_id) do update
        set participants = excluded.participants, indicator_label = excluded.indicator_label,
            indicator_target = excluded.indicator_target, indicator_result = excluded.indicator_result,
            observations = excluded.observations, improvements = excluded.improvements,
            updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = now()`,
    [
      actor.schoolId, projectId, participants, data.indicatorLabel, data.indicatorTarget, data.indicatorResult,
      data.observations, data.improvements, actor.memberId, actor.displayName,
    ],
  );
  await logEvent(db, actor, projectId, { kind: "bilan", message: existing ? "Bilan de l'action mis à jour." : "Bilan de l'action renseigné." });
}
