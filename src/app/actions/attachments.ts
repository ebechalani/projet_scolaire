"use server";

import { revalidatePath } from "next/cache";
import { act, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { invalide } from "@/server/errors";
import { addAttachment, ATTACHMENT_MAX_BYTES, deleteAttachment } from "@/server/services/attachments";

export async function addAttachmentAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw invalide("Choisissez un fichier à joindre.");
    // Contrôle avant lecture : un fichier trop lourd n'est jamais chargé en mémoire.
    if (file.size > ATTACHMENT_MAX_BYTES) throw invalide("Le fichier dépasse 4 Mo.");
    const data = Buffer.from(await file.arrayBuffer());
    const category = text(form, "category");
    await asActor(actor, (db) => addAttachment(db, actor, projectId, { filename: file.name, data, label: text(form, "label"), category }));
    return category === "compte_rendu_formation" ? "Compte rendu joint au bilan." : "Pièce jointe au dossier.";
  });
  revalidatePath(`/fiches/${projectId}`, "layout");
  return result;
}

export async function deleteAttachmentAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => deleteAttachment(db, actor, projectId, text(form, "attachmentId")));
    return "Pièce retirée du dossier.";
  });
  revalidatePath(`/fiches/${projectId}`, "layout");
  return result;
}
