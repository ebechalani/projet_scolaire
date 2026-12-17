"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { archiveYear, unarchiveYear } from "@/server/services/archives";
import { duplicateProject } from "@/server/services/projects";

/** Duplique un projet, puis ouvre le nouveau brouillon. */
export async function duplicateProjectAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let id = "";
  const result = await act(async () => {
    id = await asActor(actor, (db) => duplicateProject(db, actor, text(form, "projectId")));
  });
  if (id) redirect(`/fiches/${id}/fiche`);
  return result;
}

export async function archiveYearAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    const count = await asActor(actor, (db) => archiveYear(db, actor, text(form, "yearId")));
    return count === 0 ? "Aucun dossier clos à archiver pour cette année." : `${count} dossier${count > 1 ? "s archivés" : " archivé"}.`;
  });
  revalidatePath("/", "layout");
  return result;
}

export async function unarchiveYearAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    const count = await asActor(actor, (db) => unarchiveYear(db, actor, text(form, "yearId")));
    return `${count} dossier${count > 1 ? "s désarchivés" : " désarchivé"}.`;
  });
  revalidatePath("/", "layout");
  return result;
}
