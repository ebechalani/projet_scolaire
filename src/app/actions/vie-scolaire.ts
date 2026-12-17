"use server";

import { revalidatePath } from "next/cache";
import { act, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { handleDisruption } from "@/server/services/vie-scolaire";

/** Traitement d'un cours perturbé : toujours un geste explicite d'un membre de la vie scolaire. */
export async function handleDisruptionAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const status = text(form, "status");
  const result = await act(async () => {
    await asActor(actor, (db) =>
      handleDisruption(db, actor, {
        projectId: text(form, "projectId"),
        disruptionId: text(form, "disruptionId"),
        status,
        note: text(form, "note"),
      }),
    );
    return status === "a_traiter" ? "Le cours est de nouveau « à traiter »." : "Traitement enregistré.";
  });
  revalidatePath("/vie-scolaire");
  return result;
}
