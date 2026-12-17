"use server";

import { revalidatePath } from "next/cache";
import { act, list, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { invalide } from "@/server/errors";
import { addMedia, deleteMedia, MEDIA_MAX_BYTES, setMediaCaption, setMediaRights } from "@/server/services/media";

function refresh(projectId: string) {
  revalidatePath(`/fiches/${projectId}`, "layout");
  revalidatePath("/mediatheque");
  revalidatePath("/communication", "layout");
}

export async function addMediaAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw invalide("Choisissez un fichier à déposer.");
    // Contrôle avant lecture : un fichier trop lourd n'est jamais chargé en mémoire.
    if (file.size > MEDIA_MAX_BYTES) throw invalide("Le fichier dépasse 4 Mo.");
    const data = Buffer.from(await file.arrayBuffer());
    await asActor(actor, (db) => addMedia(db, actor, projectId, { filename: file.name, data, kind: text(form, "kind"), caption: text(form, "caption") }));
    return "Média déposé. Il est privé : seule l'équipe du projet le voit.";
  });
  refresh(projectId);
  return result;
}

export async function mediaRightsAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const withdraw = text(form, "withdraw") === "1";
  const result = await act(async () => {
    await asActor(actor, (db) =>
      setMediaRights(db, actor, projectId, text(form, "mediaId"), {
        channels: withdraw ? [] : list(form, "channels"),
        basis: text(form, "basis"),
        confirmed: form.get("confirmed") === "on",
      }),
    );
    return withdraw ? "Le média est de nouveau privé." : "Droits de diffusion enregistrés.";
  });
  refresh(projectId);
  return result;
}

export async function mediaCaptionAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => setMediaCaption(db, actor, projectId, text(form, "mediaId"), text(form, "caption")));
    return "Légende enregistrée.";
  });
  refresh(projectId);
  return result;
}

export async function deleteMediaAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    await asActor(actor, (db) => deleteMedia(db, actor, projectId, text(form, "mediaId")));
    return "Média supprimé.";
  });
  refresh(projectId);
  return result;
}
