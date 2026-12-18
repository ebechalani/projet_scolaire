"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act, list, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { confirmImport, createListImport, discardImport, type ImportResult } from "@/server/services/member-imports";

const MEMBERS = "/parametres/membres";

/** Lit la liste collée et ouvre l'aperçu. Rien n'est autorisé à cette étape. */
export async function startListImportAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let importId = "";
  const result = await act(async () => {
    importId = await asActor(actor, (db) => createListImport(db, actor, text(form, "liste")));
  });
  if (result?.error || !importId) return result;
  redirect(`${MEMBERS}/import/${importId}`);
}

/** Autorise les personnes cochées avec les rôles choisis. */
export async function confirmImportAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let outcome: ImportResult | null = null;
  const result = await act(async () => {
    outcome = await asActor(actor, (db) =>
      confirmImport(db, actor, text(form, "importId"), {
        emails: list(form, "emails"),
        roles: list(form, "roles"),
        cycleIds: list(form, "cycleIds"),
      }),
    );
  });
  const done = outcome as ImportResult | null;
  if (result?.error || !done) return result;
  revalidatePath("/", "layout");
  redirect(`${MEMBERS}?importes=${done.created}&deja=${done.alreadyMembers}`);
}

/** Abandonne la proposition : la liste lue est supprimée. */
export async function discardImportAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => discardImport(db, actor, text(form, "importId")));
  });
  if (result?.error) return result;
  redirect(MEMBERS);
}
