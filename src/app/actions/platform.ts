"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { act, text, type ActionState } from "@/server/action";
import { requirePlatformAdmin, requireSession } from "@/server/auth/session";
import {
  approveRequest,
  rejectRequest,
  replyToComplement,
  requestComplement,
  setSchoolStatus,
  submitSchoolRequest,
} from "@/server/services/schools";

export async function submitRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  return act(async () => {
    await submitSchoolRequest(session.identity, {
      schoolName: text(form, "schoolName"),
      contactEmail: text(form, "contactEmail"),
      contactPhone: text(form, "contactPhone"),
      address: text(form, "address"),
      requesterFunction: text(form, "requesterFunction"),
      timezone: text(form, "timezone"),
    });
    revalidatePath("/inscription");
    return "Votre demande a été transmise. Vous pouvez suivre son statut sur cette page.";
  });
}

export async function replyRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireSession();
  return act(async () => {
    await replyToComplement(session.identity, text(form, "requestId"), text(form, "message"));
    revalidatePath("/inscription");
    return "Votre réponse a été transmise.";
  });
}

export async function decideRequestAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const identity = await requirePlatformAdmin();
  const requestId = text(form, "requestId");
  const decision = text(form, "decision");
  const result = await act(async () => {
    if (decision === "approuver") {
      await approveRequest(identity, requestId);
      return "Demande approuvée : l'espace est créé et le demandeur en est l'administrateur local.";
    }
    if (decision === "complement") {
      await requestComplement(identity, requestId, text(form, "message"));
      return "Complément demandé.";
    }
    if (decision === "refuser") {
      await rejectRequest(identity, requestId, text(form, "message"));
      return "Demande refusée.";
    }
    return "Aucune action.";
  });
  revalidatePath("/plateforme", "layout");
  return result;
}

export async function schoolStatusAction(form: FormData): Promise<void> {
  const identity = await requirePlatformAdmin();
  const status = text(form, "status") === "suspendue" ? "suspendue" : "active";
  await setSchoolStatus(identity, text(form, "schoolId"), status);
  revalidatePath("/plateforme");
  redirect("/plateforme");
}
