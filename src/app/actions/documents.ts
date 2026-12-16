"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { act, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { deleteDocument, prepareCirculaire, saveDocument, setDocumentStatus } from "@/server/services/documents";

export type PreparedDocument =
  | { ok: true; title: string; content: string; origin: "ia" | "gabarit"; model: string | null; notice: string }
  | { ok: false; error: string };

/** « Préparer une circulaire » : renvoie une proposition, sans rien enregistrer. */
export async function prepareCirculaireAction(projectId: string): Promise<PreparedDocument> {
  const actor = await requireActor();
  try {
    const result = await asActor(actor, (db) => prepareCirculaire(db, actor, projectId));
    return { ok: true, ...result };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("[circulaire]", error);
    return { ok: false, error: "La préparation du document a échoué." };
  }
}

export async function saveDocumentAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const documentId = text(form, "documentId") || null;
  const origin = text(form, "origin");
  let createdId = "";
  const result = await act(async () => {
    const id = await asActor(actor, (db) =>
      saveDocument(db, actor, {
        projectId,
        documentId,
        kind: text(form, "kind") || "circulaire",
        title: text(form, "title"),
        content: text(form, "content"),
        origin: origin === "ia" || origin === "gabarit" ? origin : "manuel",
        aiModel: text(form, "aiModel") || null,
      }),
    );
    if (!documentId) createdId = id;
    return "Document enregistré. Il est considéré comme relu au regard de la fiche actuelle.";
  });
  revalidatePath(`/fiches/${projectId}`, "layout");
  if (createdId) redirect(`/fiches/${projectId}/documents/${createdId}`);
  return result;
}

export async function documentStatusAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const status = text(form, "status") === "finalise" ? "finalise" : "brouillon";
  const result = await act(async () => {
    await asActor(actor, (db) => setDocumentStatus(db, actor, projectId, text(form, "documentId"), status));
    return status === "finalise" ? "Document marqué comme finalisé." : "Document repassé à l'état de projet.";
  });
  revalidatePath(`/fiches/${projectId}`, "layout");
  return result;
}

export async function deleteDocumentAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(() => asActor(actor, (db) => deleteDocument(db, actor, projectId, text(form, "documentId"))));
  if (result?.ok) {
    revalidatePath(`/fiches/${projectId}`, "layout");
    redirect(`/fiches/${projectId}/documents`);
  }
  return result;
}
