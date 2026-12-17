"use server";

import { revalidatePath } from "next/cache";
import { act, list, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { createRequest, handleRequest, updateRequest, withdrawRequest, type RequestInput } from "@/server/services/communication";

function refresh(projectId: string) {
  if (projectId) revalidatePath(`/fiches/${projectId}`, "layout");
  revalidatePath("/communication", "layout");
}

function requestInput(form: FormData): RequestInput {
  return {
    title: text(form, "title"),
    body: text(form, "body"),
    channels: list(form, "channels"),
    dueDate: text(form, "dueDate") || null,
    mediaIds: list(form, "mediaIds"),
  };
}

/** L'équipe adresse sa demande au service communication. */
export async function createRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => createRequest(db, actor, projectId, requestInput(form)));
    return "Demande adressée au service communication.";
  });
  refresh(projectId);
  return result;
}

export async function updateRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => updateRequest(db, actor, projectId, text(form, "requestId"), requestInput(form)));
    return "Demande mise à jour.";
  });
  refresh(projectId);
  return result;
}

export async function withdrawRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => withdrawRequest(db, actor, projectId, text(form, "requestId")));
    return "Demande retirée.";
  });
  refresh(projectId);
  return result;
}

/** Le service communication fait avancer la demande (le bouton cliqué porte l'état visé). */
export async function handleRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const status = text(form, "status");
  const result = await act(async () => {
    await asActor(actor, (db) =>
      handleRequest(db, actor, text(form, "requestId"), {
        status,
        finalText: text(form, "finalText"),
        commNote: text(form, "commNote"),
        publishedChannels: list(form, "publishedChannels"),
        publicationRef: text(form, "publicationRef"),
        rightsChecked: form.get("rightsChecked") === "on",
      }),
    );
    return status === "publie" ? "Publication enregistrée." : status === "pret" ? "Demande marquée « Prêt »." : "Demande remise « À préparer ».";
  });
  refresh(text(form, "projectId"));
  return result;
}
