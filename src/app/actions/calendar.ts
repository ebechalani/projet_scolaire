"use server";

import { revalidatePath } from "next/cache";
import { act, list, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { deletePeriod, grantException, revokeException, savePeriod } from "@/server/services/periods";

function refresh() {
  revalidatePath("/parametres/calendrier");
  revalidatePath("/accueil");
}

export async function savePeriodAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) =>
      savePeriod(db, actor, {
        id: text(form, "id") || null,
        label: text(form, "label"),
        kind: text(form, "kind"),
        startDate: text(form, "startDate"),
        endDate: text(form, "endDate") || text(form, "startDate"),
        reason: text(form, "reason"),
        levelIds: list(form, "levelIds"),
        actionTypes: list(form, "actionTypes"),
      }),
    );
    return "Période enregistrée.";
  });
  refresh();
  return result;
}

export async function deletePeriodAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => deletePeriod(db, actor, text(form, "id")));
    return "Période supprimée.";
  });
  refresh();
  return result;
}

export async function grantExceptionAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) =>
      grantException(db, actor, { periodId: text(form, "periodId"), memberId: text(form, "memberId"), reason: text(form, "reason") }),
    );
    return "Dérogation accordée et journalisée.";
  });
  refresh();
  return result;
}

export async function revokeExceptionAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => revokeException(db, actor, text(form, "exceptionId")));
    return "Dérogation retirée.";
  });
  refresh();
  return result;
}
