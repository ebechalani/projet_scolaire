"use server";

import { revalidatePath } from "next/cache";
import { act, numberOrNull, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { invalide } from "@/server/errors";
import { saveReview } from "@/server/services/reviews";

export async function saveReviewAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = text(form, "projectId");
  const result = await act(async () => {
    const raw = text(form, "participants").trim();
    const participants = numberOrNull(form, "participants");
    if (raw !== "" && participants === null) throw invalide("Le nombre de participants doit être un nombre entier positif.");
    await asActor(actor, (db) =>
      saveReview(db, actor, projectId, {
        participants,
        indicatorLabel: text(form, "indicatorLabel"),
        indicatorTarget: text(form, "indicatorTarget"),
        indicatorResult: text(form, "indicatorResult"),
        observations: text(form, "observations"),
        improvements: text(form, "improvements"),
      }),
    );
    return "Bilan enregistré.";
  });
  revalidatePath(`/fiches/${projectId}`, "layout");
  return result;
}
