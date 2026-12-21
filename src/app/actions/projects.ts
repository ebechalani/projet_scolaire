"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { unstable_rethrow } from "next/navigation";
import { act, numberOrNull, safePath, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { markRead } from "@/server/services/notifications";
import { deleteProject } from "@/server/services/project-deletion";
import { createDraft, deleteDraft, findConflicts, saveFiche, type Conflict } from "@/server/services/projects";
import {
  cancelProject,
  decideStep,
  IncompleteError,
  markRealized,
  openRevision,
  openStep,
  projectPeriodAlerts,
  remindStep,
  saveFinance,
  submitProject,
  type Decision,
} from "@/server/services/workflow";
import type { PeriodAlert } from "@/server/services/periods";
import type { FinanceLineInput } from "@/domain/budget";
import type { Missing } from "@/domain/fiche";

const dossier = (id: string, tab = "") => `/fiches/${id}${tab ? `/${tab}` : ""}`;

function refresh(projectId: string) {
  revalidatePath(`/fiches/${projectId}`, "layout");
}

export async function createFicheAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let id = "";
  const result = await act(async () => {
    id = await asActor(actor, (db) => createDraft(db, actor, { title: text(form, "title"), startDate: text(form, "startDate") || null, eventId: text(form, "eventId") || null }),
    );
  });
  if (id) redirect(dossier(id, "fiche"));
  return result;
}

export type SaveFicheResult =
  | { ok: true; updatedAt: string; conflicts: Conflict[]; periods: PeriodAlert[] }
  | { ok: false; error: string };

/** Enregistrement (automatique ou manuel) du brouillon. */
export async function saveFicheAction(projectId: string, data: unknown): Promise<SaveFicheResult> {
  const actor = await requireActor();
  try {
    return await asActor(actor, async (db) => {
      const saved = await saveFiche(db, actor, projectId, data);
      const conflicts = await findConflicts(db, actor, projectId);
      const periods = await projectPeriodAlerts(db, actor, projectId);
      return { ok: true as const, updatedAt: saved.updatedAt, conflicts, periods };
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("[enregistrement]", error);
    return { ok: false, error: "L'enregistrement a échoué. Votre saisie est conservée dans ce navigateur." };
  }
}

export type SubmitFicheResult = { ok: true } | { ok: false; error: string; missing?: Missing[] };

export async function submitFicheAction(projectId: string): Promise<SubmitFicheResult> {
  const actor = await requireActor();
  try {
    await asActor(actor, (db) => submitProject(db, actor, projectId));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof IncompleteError) {
      return { ok: false, error: "La fiche est incomplète : corrigez les points signalés avant de la déposer.", missing: error.missing };
    }
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("[depot]", error);
    return { ok: false, error: "Le dépôt a échoué. Votre fiche reste enregistrée en l'état." };
  }
  refresh(projectId);
  return { ok: true };
}

export async function deleteDraftAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(() => asActor(actor, (db) => deleteDraft(db, actor, text(form, "projectId"))));
  if (result?.ok) redirect("/fiches?vue=mes-fiches");
  return result;
}

/**
 * Suppression définitive par l'administrateur local, avec motif. Depuis le
 * dossier, la personne est ramenée à la liste : la page du dossier n'existe plus.
 */
export async function deleteProjectAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => deleteProject(db, actor, text(form, "projectId"), text(form, "reason")));
    return "Fiche supprimée définitivement.";
  });
  if (result?.ok) {
    revalidatePath("/", "layout");
    if (text(form, "from") === "dossier") redirect("/fiches");
  }
  return result;
}

/** Première ouverture par une personne habilitée : « en cours d'examen ». */
export async function openStepAction(projectId: string): Promise<boolean> {
  const actor = await requireActor();
  try {
    const opened = await asActor(actor, (db) => openStep(db, actor, projectId));
    if (opened) refresh(projectId);
    return opened;
  } catch (error) {
    unstable_rethrow(error);
    return false;
  }
}

export async function decideStepAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const decision = text(form, "decision") as Decision;
  const result = await act(async () => {
    if (!["valider", "complements", "refuser"].includes(decision)) throw new AppError("invalide", "Décision inconnue.");
    await asActor(actor, (db) =>
      decideStep(db, actor, {
        projectId,
        stepId: text(form, "stepId"),
        versionNo: Number(text(form, "versionNo")),
        decision,
        comment: text(form, "comment"),
      }),
    );
    return decision === "valider" ? "Visa accordé." : decision === "complements" ? "Compléments demandés à l'équipe du projet." : "Demande refusée.";
  });
  refresh(projectId);
  return result;
}

export async function remindAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => remindStep(db, actor, projectId));
    return "Relance envoyée (notification interne).";
  });
  refresh(projectId);
  return result;
}

export async function realizeAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => markRealized(db, actor, projectId));
    return "Réalisation confirmée.";
  });
  refresh(projectId);
  return result;
}

export async function cancelAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => cancelProject(db, actor, projectId, text(form, "reason")));
    return "Action annulée.";
  });
  refresh(projectId);
  return result;
}

export async function revisionAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(() => asActor(actor, (db) => openRevision(db, actor, projectId, text(form, "reason"))));
  if (result?.ok) {
    refresh(projectId);
    redirect(dossier(projectId, "fiche"));
  }
  return result;
}

export async function saveFinanceAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    const count = Number(text(form, "lineCount")) || 0;
    const lines: FinanceLineInput[] = [];
    for (let i = 0; i < Math.min(count, 100); i++) {
      lines.push({
        label: text(form, `label-${i}`),
        amount: numberOrNull(form, `amount-${i}`),
        currency: text(form, `currency-${i}`),
        nature: text(form, `nature-${i}`) === "recette" ? "recette" : "depense",
        phase: text(form, `phase-${i}`) === "realise" ? "realise" : "previsionnel",
        payer: text(form, `payer-${i}`) === "familles" ? "familles" : "etablissement",
      });
    }
    await asActor(actor, (db) => saveFinance(db, actor, projectId, { lines, notes: text(form, "notes") }));
    return "Section du service financier enregistrée.";
  });
  refresh(projectId);
  return result;
}

export async function markReadAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  const id = text(form, "id") || "toutes";
  await asActor(actor, (db) => markRead(db, actor, id));
  revalidatePath("/", "layout");
  const href = safePath(text(form, "href"), "");
  if (href) redirect(href);
}
