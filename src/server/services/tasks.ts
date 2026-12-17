// Tâches collaboratives d'un projet : liste, affectation, états, commentaires,
// propositions (agent IA, règles locales, modèles) et signalement des retards.

import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { generateTasks, type AiProvider } from "../ai";
import { notify } from "./notifications";
import { ARCHIVED_MESSAGE, loadVisibleProject, logEvent } from "./projects";
import { formatDateLong, formatPeriod, isIsoDate, normalizeTime, todayIn } from "@/domain/dates";
import {
  allowedTransitions,
  isLate,
  proposeFromTemplates,
  taskProgress,
  type TaskCapabilities,
  type TaskProgress,
  type TaskProposal,
  type TaskTemplate,
} from "@/domain/taches";
import {
  ACTION_TYPES,
  ACTION_TYPE_LABELS,
  ROLES,
  TASK_ORIGINS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  type ActionType,
  type Role,
  type TaskOrigin,
  type TaskStatus,
} from "@/domain/referentiel";

export type TaskComment = { id: string; authorName: string; body: string; createdAt: Date };

export type TaskItem = {
  id: string;
  projectId: string;
  projectTitle: string;
  title: string;
  description: string;
  assigneeId: string | null;
  assigneeName: string | null;
  suggestedRole: Role | null;
  validatorId: string | null;
  validatorName: string | null;
  dueDate: string | null;
  status: TaskStatus;
  origin: TaskOrigin;
  late: boolean;
  createdByName: string;
  completedAt: Date | null;
  comments: TaskComment[];
  who: TaskCapabilities;
  /** États que la personne connectée peut donner à la tâche. */
  transitions: TaskStatus[];
  canComment: boolean;
};

type TaskRow = {
  id: string;
  project_id: string;
  project_title: string;
  organizer_id: string;
  is_coorganizer: boolean;
  title: string;
  description: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  suggested_role: Role | null;
  validator_id: string | null;
  validator_name: string | null;
  due_date: string | null;
  status: TaskStatus;
  origin: TaskOrigin;
  created_by: string;
  created_by_name: string;
  completed_at: Date | null;
};

const TASK_SELECT = `
  select t.id, t.project_id, p.title as project_title, p.organizer_id,
         exists (select 1 from project_people pp
                  where pp.project_id = p.id and pp.member_id = $2 and pp.kind = 'coorganisateur') as is_coorganizer,
         t.title, t.description, t.assignee_id, a.display_name as assignee_name, t.suggested_role,
         t.validator_id, v.display_name as validator_name, t.due_date, t.status, t.origin,
         t.created_by, c.display_name as created_by_name, t.completed_at
    from tasks t
    join projects p on p.id = t.project_id
    join memberships c on c.id = t.created_by
    left join memberships a on a.id = t.assignee_id
    left join memberships v on v.id = t.validator_id
   where t.school_id = $1`;

function capabilities(actor: Actor, row: TaskRow): TaskCapabilities {
  return {
    manager: row.organizer_id === actor.memberId || row.is_coorganizer,
    assignee: row.assignee_id === actor.memberId,
    validator: row.validator_id === actor.memberId,
  };
}

async function toItems(db: Db, actor: Actor, rows: TaskRow[]): Promise<TaskItem[]> {
  const today = todayIn(actor.school.timezone);
  const comments = await db.query<{ id: string; task_id: string; author_name: string; body: string; created_at: Date }>(
    "select id, task_id, author_name, body, created_at from task_comments where school_id = $1 and task_id = any($2) order by created_at",
    [actor.schoolId, rows.map((r) => r.id)],
  );
  return rows.map((r) => {
    const who = capabilities(actor, r);
    return {
      id: r.id,
      projectId: r.project_id,
      projectTitle: r.project_title || "(sans titre)",
      title: r.title,
      description: r.description ?? "",
      assigneeId: r.assignee_id,
      assigneeName: r.assignee_name,
      suggestedRole: r.suggested_role,
      validatorId: r.validator_id,
      validatorName: r.validator_name,
      dueDate: r.due_date,
      status: r.status,
      origin: r.origin,
      late: isLate({ status: r.status, dueDate: r.due_date }, today),
      createdByName: r.created_by_name,
      completedAt: r.completed_at,
      comments: comments
        .filter((c) => c.task_id === r.id)
        .map((c) => ({ id: c.id, authorName: c.author_name, body: c.body, createdAt: c.created_at })),
      who,
      transitions: allowedTransitions({ status: r.status, hasValidator: r.validator_id !== null }, who),
      canComment: who.manager || who.assignee || who.validator,
    };
  });
}

/** Tâches d'un dossier, pour toute personne autorisée à l'ouvrir. */
export async function listProjectTasks(
  db: Db,
  actor: Actor,
  projectId: string,
): Promise<{ tasks: TaskItem[]; progress: TaskProgress; canManage: boolean }> {
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  const rows = await db.query<TaskRow>(`${TASK_SELECT} and t.project_id = $3 order by t.sort, t.created_at`, [
    actor.schoolId,
    actor.memberId,
    projectId,
  ]);
  const tasks = await toItems(db, actor, rows);
  return { tasks, progress: taskProgress(tasks, todayIn(actor.school.timezone)), canManage: access.isTeam && project.core.archivedAt === null };
}

export type MyTask = TaskItem & { projectPeriod: string; canOpenProject: boolean };

/**
 * Vue personnelle, toutes actions confondues : tâches dont je suis responsable
 * ou que je dois vérifier. Le responsable d'une tâche voit l'intitulé et la
 * date du projet, pas le dossier (sauf s'il y a droit par ailleurs).
 */
export async function listMyTasks(db: Db, actor: Actor): Promise<MyTask[]> {
  const rows = await db.query<TaskRow & { start_date: string | null; end_date: string | null; start_time: string | null; end_time: string | null }>(
    `${TASK_SELECT.replace("t.created_by, c.display_name", "p.start_date, p.end_date, p.start_time, p.end_time, t.created_by, c.display_name")}
       and (t.assignee_id = $2 or t.validator_id = $2)
     order by (t.status = 'terminee'), t.due_date nulls last, t.created_at`,
    [actor.schoolId, actor.memberId],
  );
  const items = await toItems(db, actor, rows);
  const result: MyTask[] = [];
  for (let i = 0; i < items.length; i++) {
    const row = rows[i];
    let canOpenProject = items[i].who.manager;
    if (!canOpenProject) {
      try {
        await loadVisibleProject(db, actor, row.project_id);
        canOpenProject = true;
      } catch {
        canOpenProject = false;
      }
    }
    result.push({
      ...items[i],
      projectPeriod: formatPeriod(row.start_date, row.end_date, normalizeTime(row.start_time), normalizeTime(row.end_time)),
      canOpenProject,
    });
  }
  return result;
}

export async function countMyTasks(db: Db, actor: Actor): Promise<{ open: number; late: number }> {
  const today = todayIn(actor.school.timezone);
  const row = await db.one<{ open: string; late: string }>(
    `select count(*) filter (where (assignee_id = $2 and status <> 'terminee') or (validator_id = $2 and status = 'a_verifier')) as open,
            count(*) filter (where assignee_id = $2 and status <> 'terminee' and due_date < $3::date) as late
       from tasks where school_id = $1 and (assignee_id = $2 or validator_id = $2)`,
    [actor.schoolId, actor.memberId, today],
  );
  return { open: Number(row.open), late: Number(row.late) };
}

// ── Création et modification (équipe du projet) ──────────────────────────────

export type TaskInput = {
  title: string;
  description?: string | null;
  assigneeId?: string | null;
  validatorId?: string | null;
  dueDate?: string | null;
  suggestedRole?: string | null;
};

async function normalize(db: Db, actor: Actor, input: TaskInput) {
  const title = input.title.trim().slice(0, 200);
  if (title.length < 3) throw invalide("Donnez un intitulé à la tâche.");
  const description = (input.description ?? "").trim().slice(0, 2000);
  const dueDate = input.dueDate && isIsoDate(input.dueDate) ? input.dueDate : null;
  if (input.dueDate && !dueDate) throw invalide("L'échéance n'est pas une date valide.");
  const assigneeId = input.assigneeId || null;
  const validatorId = input.validatorId || null;
  if (assigneeId && validatorId && assigneeId === validatorId) {
    throw invalide("Le validateur d'une tâche ne peut pas être son responsable.");
  }
  const ids = [assigneeId, validatorId].filter((id): id is string => id !== null);
  if (ids.length > 0) {
    const found = await db.query<{ id: string }>(
      "select id from memberships where school_id = $1 and status <> 'desactive' and id = any($2)",
      [actor.schoolId, ids],
    );
    if (found.length !== new Set(ids).size) throw invalide("La personne choisie n'est pas membre de l'établissement.");
  }
  const suggestedRole = input.suggestedRole && (ROLES as readonly string[]).includes(input.suggestedRole) ? (input.suggestedRole as Role) : null;
  return { title, description, dueDate, assigneeId, validatorId, suggestedRole };
}

/**
 * Prévient les personnes concernées par une tâche. Le responsable et le
 * validateur sont renvoyés vers « Mes tâches » ; l'équipe, vers le dossier.
 */
async function notifyTaskPeople(
  db: Db,
  actor: Actor,
  task: { id: string; project_id: string; assignee_id: string | null; validator_id: string | null },
  recipients: (string | null)[],
  payload: { kind: string; title: string; body: string; dedupeKey: string },
): Promise<void> {
  const ids = [...new Set(recipients.filter((id): id is string => id !== null && id !== actor.memberId))];
  const personal = ids.filter((id) => id === task.assignee_id || id === task.validator_id);
  const team = ids.filter((id) => !personal.includes(id));
  await notify(db, actor.schoolId, personal, { ...payload, projectId: null, href: `/taches#tache-${task.id}` });
  await notify(db, actor.schoolId, team, { ...payload, projectId: null, href: `/fiches/${task.project_id}/taches#tache-${task.id}` });
}

async function notifyAssignment(db: Db, actor: Actor, taskId: string, title: string, projectTitle: string, assigneeId: string | null, dueDate: string | null) {
  if (!assigneeId || assigneeId === actor.memberId) return;
  await notify(db, actor.schoolId, [assigneeId], {
    kind: "tache_affectee",
    projectId: null,
    title: `Tâche à réaliser : ${title}`,
    body: `${actor.displayName} vous a confié cette tâche pour « ${projectTitle} »${dueDate ? `, à terminer avant le ${formatDateLong(dueDate)}` : ""}.`,
    href: `/taches#tache-${taskId}`,
    dedupeKey: `tache:${taskId}:affectation:${assigneeId}`,
  });
}

/**
 * Crée une tâche. C'est le SEUL point où une personne est sollicitée : une
 * proposition (IA, règles ou modèle) ne devient une tâche qu'en passant ici,
 * à la demande explicite d'un membre de l'équipe.
 */
export async function createTask(db: Db, actor: Actor, projectId: string, input: TaskInput, origin: string = "manuelle"): Promise<string> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut créer des tâches.");
  if (["refusee", "annulee"].includes(project.core.status)) throw refuse("Ce dossier est clos : aucune tâche ne peut y être ajoutée.");
  if (!(TASK_ORIGINS as readonly string[]).includes(origin)) throw invalide("Origine de tâche inconnue.");
  const t = await normalize(db, actor, input);
  const row = await db.one<{ id: string }>(
    `insert into tasks (school_id, project_id, title, description, assignee_id, validator_id, due_date, suggested_role, origin, created_by,
                        sort)
     values ($1, $2, $3, nullif($4, ''), $5, $6, $7, $8, $9, $10,
             (select coalesce(max(sort), 0) + 1 from tasks where project_id = $2))
     returning id`,
    [actor.schoolId, projectId, t.title, t.description, t.assigneeId, t.validatorId, t.dueDate, t.suggestedRole, origin, actor.memberId],
  );
  await notifyAssignment(db, actor, row.id, t.title, project.core.title, t.assigneeId, t.dueDate);
  return row.id;
}

async function loadTask(db: Db, actor: Actor, taskId: string, lock = false): Promise<{ row: TaskRow; who: TaskCapabilities }> {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) throw introuvable("Tâche introuvable.");
  const row = await db.maybeOne<TaskRow>(`${TASK_SELECT} and t.id = $3 ${lock ? "for update of t" : ""}`, [
    actor.schoolId,
    actor.memberId,
    taskId,
  ]);
  if (!row) throw introuvable("Tâche introuvable.");
  if (lock) {
    const archived = await db.maybeOne("select 1 from projects where id = $1 and archived_at is not null", [row.project_id]);
    if (archived) throw refuse(ARCHIVED_MESSAGE);
  }
  const who = capabilities(actor, row);
  if (!who.manager && !who.assignee && !who.validator) {
    // Ni équipe, ni responsable, ni validateur : il faut au moins pouvoir ouvrir le dossier.
    try {
      await loadVisibleProject(db, actor, row.project_id);
    } catch {
      throw introuvable("Tâche introuvable.");
    }
  }
  return { row, who };
}

export async function updateTask(db: Db, actor: Actor, taskId: string, input: TaskInput): Promise<void> {
  const { row, who } = await loadTask(db, actor, taskId, true);
  if (!who.manager) throw refuse("Seule l'équipe du projet peut modifier cette tâche.");
  const t = await normalize(db, actor, input);
  // Retirer le validateur d'une tâche « à vérifier » la remet en cours.
  const status: TaskStatus = row.status === "a_verifier" && !t.validatorId ? "en_cours" : row.status;
  await db.query(
    `update tasks
        set title = $3, description = nullif($4, ''), assignee_id = $5, validator_id = $6, due_date = $7,
            suggested_role = case when $5::uuid is null then suggested_role else null end,
            status = $8, overdue_notified_for = case when due_date is distinct from $7::date then null else overdue_notified_for end,
            updated_at = now()
      where school_id = $1 and id = $2`,
    [actor.schoolId, taskId, t.title, t.description, t.assigneeId, t.validatorId, t.dueDate, status],
  );
  if (t.assigneeId !== row.assignee_id) {
    await notifyAssignment(db, actor, taskId, t.title, row.project_title, t.assigneeId, t.dueDate);
  }
}

export async function deleteTask(db: Db, actor: Actor, taskId: string): Promise<void> {
  const { who } = await loadTask(db, actor, taskId, true);
  if (!who.manager) throw refuse("Seule l'équipe du projet peut supprimer cette tâche.");
  await db.query("delete from tasks where school_id = $1 and id = $2", [actor.schoolId, taskId]);
}

export async function setTaskStatus(db: Db, actor: Actor, taskId: string, status: string): Promise<void> {
  if (!(TASK_STATUSES as readonly string[]).includes(status)) throw invalide("État de tâche inconnu.");
  const target = status as TaskStatus;
  const { row, who } = await loadTask(db, actor, taskId, true);
  if (row.status === target) return;
  const allowed = allowedTransitions({ status: row.status, hasValidator: row.validator_id !== null }, who);
  if (!allowed.includes(target)) {
    throw refuse(
      target === "terminee" && row.validator_id !== null
        ? "Cette tâche doit être vérifiée par son validateur avant d'être terminée."
        : "Vous ne pouvez pas donner cet état à la tâche.",
    );
  }
  const updated = await db.one<{ updated_at: Date }>(
    `update tasks
        set status = $3, updated_at = now(),
            completed_at = case when $3 = 'terminee' then now() else null end,
            completed_by = case when $3 = 'terminee' then $4::uuid else null end
      where school_id = $1 and id = $2
      returning updated_at`,
    [actor.schoolId, taskId, target, actor.memberId],
  );
  const stamp = updated.updated_at.getTime();
  if (target === "a_verifier" && row.validator_id) {
    await notifyTaskPeople(db, actor, row, [row.validator_id], {
      kind: "tache_a_verifier",
      title: `Tâche à vérifier : ${row.title}`,
      body: `${actor.displayName} a terminé cette tâche pour « ${row.project_title} » et attend votre vérification.`,
      dedupeKey: `tache:${taskId}:a_verifier:${stamp}`,
    });
  }
  if (target === "terminee" || (row.status === "a_verifier" && target === "en_cours")) {
    await notifyTaskPeople(db, actor, row, [row.created_by, row.assignee_id], {
      kind: "tache_etat",
      title: target === "terminee" ? `Tâche terminée : ${row.title}` : `Tâche à reprendre : ${row.title}`,
      body: `${actor.displayName} a passé la tâche à l'état « ${TASK_STATUS_LABELS[target]} » (« ${row.project_title} »).`,
      dedupeKey: `tache:${taskId}:etat:${stamp}`,
    });
  }
}

export async function addTaskComment(db: Db, actor: Actor, taskId: string, body: string): Promise<void> {
  const { row, who } = await loadTask(db, actor, taskId, true);
  if (!who.manager && !who.assignee && !who.validator) {
    throw refuse("Seuls l'équipe du projet, le responsable et le validateur peuvent commenter cette tâche.");
  }
  const text = body.trim().slice(0, 2000);
  if (text.length < 2) throw invalide("Le commentaire est vide.");
  const comment = await db.one<{ id: string }>(
    `insert into task_comments (school_id, task_id, author_id, author_name, body) values ($1, $2, $3, $4, $5) returning id`,
    [actor.schoolId, taskId, actor.memberId, actor.displayName, text],
  );
  await notifyTaskPeople(db, actor, row, [row.created_by, row.assignee_id, row.validator_id], {
    kind: "tache_commentaire",
    title: `Commentaire sur la tâche : ${row.title}`,
    body: `${actor.displayName} : ${text.slice(0, 200)}`,
    dedupeKey: `tache:${taskId}:commentaire:${comment.id}`,
  });
}

// ── Propositions ─────────────────────────────────────────────────────────────

export type TaskProposals = {
  proposals: TaskProposal[];
  origin: "ia" | "regles" | "modele";
  model: string | null;
  notice: string;
};

/**
 * « Proposer les tâches » : renvoie des propositions, sans rien enregistrer et
 * sans prévenir qui que ce soit. Chaque proposition doit être acceptée.
 */
export async function proposeTasks(
  db: Db,
  actor: Actor,
  projectId: string,
  source: "agent" | "modeles",
  provider?: AiProvider | null,
): Promise<TaskProposals> {
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut préparer des tâches.");
  const existing = (await db.query<{ title: string }>("select title from tasks where project_id = $1", [projectId])).map((t) => t.title);
  if (source === "modeles") {
    const templates = await listTaskTemplates(db, actor, { activeOnly: true });
    const known = new Set(existing.map((t) => t.trim().toLowerCase()));
    const proposals = proposeFromTemplates(templates, project.fiche).filter((p) => !known.has(p.title.trim().toLowerCase()));
    return {
      proposals,
      origin: "modele",
      model: null,
      notice: "Relisez chaque tâche et adaptez-la à ce projet avant de l'accepter.",
    };
  }
  const typeLabel = project.fiche.actionType ? ACTION_TYPE_LABELS[project.fiche.actionType] : "";
  return provider === undefined
    ? generateTasks(project.fiche, typeLabel, existing)
    : generateTasks(project.fiche, typeLabel, existing, provider);
}

/** Accepte une proposition relue : c'est seulement ici qu'elle devient une tâche. */
export async function acceptProposal(
  db: Db,
  actor: Actor,
  projectId: string,
  input: TaskInput,
  origin: "ia" | "regles" | "modele",
): Promise<string> {
  const id = await createTask(db, actor, projectId, input, origin);
  await logEvent(db, actor, projectId, {
    kind: "tache",
    message: `Tâche acceptée après relecture d'une proposition (${origin === "ia" ? "agent IA" : origin === "modele" ? "modèle de l'établissement" : "règles de l'application"}) : ${input.title.trim()}.`,
  });
  return id;
}

// ── Modèles de l'établissement ───────────────────────────────────────────────

export type TaskTemplateItem = TaskTemplate & { id: string; active: boolean };

export async function listTaskTemplates(db: Db, actor: Actor, options: { activeOnly?: boolean } = {}): Promise<TaskTemplateItem[]> {
  const rows = await db.query<{
    id: string;
    action_type: ActionType | null;
    title: string;
    description: string | null;
    days_before: number | null;
    suggested_role: Role | null;
    active: boolean;
  }>(
    `select id, action_type, title, description, days_before, suggested_role, active
       from task_templates where school_id = $1 ${options.activeOnly ? "and active" : ""}
      order by sort, created_at`,
    [actor.schoolId],
  );
  return rows.map((r) => ({
    id: r.id,
    actionType: r.action_type,
    title: r.title,
    description: r.description ?? "",
    daysBefore: r.days_before,
    role: r.suggested_role,
    active: r.active,
  }));
}

export async function saveTaskTemplate(
  db: Db,
  actor: Actor,
  input: { id?: string | null; actionType?: string | null; title: string; description?: string; daysBefore?: number | null; role?: string | null; active?: boolean },
): Promise<void> {
  requireRole(actor, "admin");
  const title = input.title.trim().slice(0, 200);
  if (title.length < 3) throw invalide("Donnez un intitulé au modèle de tâche.");
  const actionType = input.actionType && (ACTION_TYPES as readonly string[]).includes(input.actionType) ? input.actionType : null;
  const role = input.role && (ROLES as readonly string[]).includes(input.role) ? input.role : null;
  const days = input.daysBefore ?? null;
  if (days !== null && (!Number.isInteger(days) || Math.abs(days) > 365)) throw invalide("Le délai doit être un nombre entier de jours (365 au plus).");
  const description = (input.description ?? "").trim().slice(0, 1000);
  if (input.id) {
    const rows = await db.query(
      `update task_templates set action_type = $3, title = $4, description = nullif($5, ''), days_before = $6, suggested_role = $7, active = $8
        where school_id = $1 and id = $2 returning id`,
      [actor.schoolId, input.id, actionType, title, description, days, role, input.active ?? true],
    );
    if (rows.length === 0) throw introuvable("Modèle introuvable.");
  } else {
    await db.query(
      `insert into task_templates (school_id, action_type, title, description, days_before, suggested_role, sort)
       values ($1, $2, $3, nullif($4, ''), $5, $6, (select coalesce(max(sort), 0) + 1 from task_templates where school_id = $1))`,
      [actor.schoolId, actionType, title, description, days, role],
    );
  }
}

export async function deleteTaskTemplate(db: Db, actor: Actor, id: string): Promise<void> {
  requireRole(actor, "admin");
  await db.query("delete from task_templates where school_id = $1 and id = $2", [actor.schoolId, id]);
}

// ── Retards ──────────────────────────────────────────────────────────────────

/**
 * Signale une fois chaque tâche dont l'échéance est dépassée, à son
 * responsable et à la personne qui l'a créée. Appelé par le contrôle quotidien.
 */
export async function notifyOverdueTasks(db: Db, schoolId: string, today: string): Promise<number> {
  const rows = await db.query<{ id: string; title: string; due_date: string; assignee_id: string | null; created_by: string; project_title: string; project_id: string }>(
    `select t.id, t.title, t.due_date, t.assignee_id, t.created_by, p.title as project_title, p.id as project_id
       from tasks t join projects p on p.id = t.project_id
      where t.school_id = $1 and t.status <> 'terminee' and t.due_date < $2::date
        and p.status not in ('refusee', 'annulee')
        and (t.overdue_notified_for is null or t.overdue_notified_for <> t.due_date)
      for update of t`,
    [schoolId, today],
  );
  for (const task of rows) {
    const payload = {
      kind: "tache_retard",
      projectId: null,
      title: `Tâche en retard : ${task.title}`,
      body: `L'échéance du ${formatDateLong(task.due_date)} est dépassée (« ${task.project_title || "(sans titre)"} »).`,
      dedupeKey: `tache:${task.id}:retard:${task.due_date}`,
    };
    if (task.assignee_id) await notify(db, schoolId, [task.assignee_id], { ...payload, href: `/taches#tache-${task.id}` });
    if (task.created_by !== task.assignee_id) {
      await notify(db, schoolId, [task.created_by], { ...payload, href: `/fiches/${task.project_id}/taches#tache-${task.id}` });
    }
    await db.query("update tasks set overdue_notified_for = due_date where school_id = $1 and id = $2", [schoolId, task.id]);
  }
  return rows.length;
}
