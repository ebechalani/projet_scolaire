"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { act, numberOrNull, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import {
  acceptProposal,
  addTaskComment,
  createTask,
  deleteTask,
  deleteTaskTemplate,
  proposeTasks,
  saveTaskTemplate,
  setTaskStatus,
  updateTask,
  type TaskInput,
  type TaskProposals,
} from "@/server/services/tasks";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/domain/referentiel";

function refresh(projectId: string) {
  if (projectId) revalidatePath(`/fiches/${projectId}`, "layout");
  revalidatePath("/taches");
}

function taskInput(form: FormData): TaskInput {
  return {
    title: text(form, "title"),
    description: text(form, "description"),
    assigneeId: text(form, "assigneeId") || null,
    validatorId: text(form, "validatorId") || null,
    dueDate: text(form, "dueDate") || null,
    suggestedRole: text(form, "suggestedRole") || null,
  };
}

export async function createTaskAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => createTask(db, actor, projectId, taskInput(form)));
    return "Tâche ajoutée.";
  });
  refresh(projectId);
  return result;
}

export async function updateTaskAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => updateTask(db, actor, text(form, "taskId"), taskInput(form)));
    return "Tâche mise à jour.";
  });
  refresh(text(form, "projectId"));
  return result;
}

export async function deleteTaskAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => deleteTask(db, actor, text(form, "taskId")));
    return "Tâche supprimée.";
  });
  refresh(text(form, "projectId"));
  return result;
}

export async function taskStatusAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const status = text(form, "status");
  const result = await act(async () => {
    await asActor(actor, (db) => setTaskStatus(db, actor, text(form, "taskId"), status));
    return `État enregistré : ${TASK_STATUS_LABELS[status as TaskStatus] ?? status}.`;
  });
  refresh(text(form, "projectId"));
  return result;
}

export async function taskCommentAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => addTaskComment(db, actor, text(form, "taskId"), text(form, "body")));
    return "Commentaire ajouté.";
  });
  refresh(text(form, "projectId"));
  return result;
}

export type ProposedTasks = ({ ok: true } & TaskProposals) | { ok: false; error: string };

/** « Proposer les tâches » : des propositions seulement. Rien n'est créé, personne n'est prévenu. */
export async function proposeTasksAction(projectId: string, source: "agent" | "modeles"): Promise<ProposedTasks> {
  const actor = await requireActor();
  try {
    const result = await asActor(actor, (db) => proposeTasks(db, actor, projectId, source === "modeles" ? "modeles" : "agent"));
    return { ok: true, ...result };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("[tâches]", error instanceof Error ? error.message : "erreur inconnue");
    return { ok: false, error: "La préparation des propositions a échoué." };
  }
}

/** Accord de l'utilisateur sur UNE proposition relue : elle devient alors une tâche. */
export async function acceptProposalAction(form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const raw = text(form, "origin");
  const origin = raw === "ia" || raw === "modele" ? raw : "regles";
  const result = await act(async () => {
    await asActor(actor, (db) => acceptProposal(db, actor, projectId, taskInput(form), origin));
    return "Tâche créée.";
  });
  refresh(projectId);
  return result;
}

// ── Modèles de tâches de l'établissement ─────────────────────────────────────

export async function saveTaskTemplateAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) =>
      saveTaskTemplate(db, actor, {
        id: text(form, "id") || null,
        actionType: text(form, "actionType") || null,
        title: text(form, "title"),
        description: text(form, "description"),
        daysBefore: numberOrNull(form, "daysBefore"),
        role: text(form, "role") || null,
        active: text(form, "id") ? form.get("active") === "on" : true,
      }),
    );
    return "Modèle enregistré.";
  });
  revalidatePath("/parametres/modeles");
  return result;
}

export async function deleteTaskTemplateAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => deleteTaskTemplate(db, actor, text(form, "id")));
    return "Modèle supprimé.";
  });
  revalidatePath("/parametres/modeles");
  return result;
}
