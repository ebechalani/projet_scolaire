"use server";

import { revalidatePath } from "next/cache";
import { act, text, type ActionState } from "@/server/action";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { retryFailedEmails, sendPendingEmails, setEmailEnabled, setMyEmailPreference } from "@/server/services/emails";

export async function emailEnabledAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const enabled = text(form, "enabled") === "oui";
  const result = await act(async () => {
    await asActor(actor, (db) => setEmailEnabled(db, actor, enabled));
    return enabled ? "Les notifications seront aussi envoyées par e-mail." : "L'envoi par e-mail est désactivé pour l'établissement.";
  });
  revalidatePath("/parametres/emails");
  return result;
}

export async function retryEmailsAction(): Promise<ActionState> {
  const actor = await requireActor();
  let count = 0;
  const result = await act(async () => {
    count = await asActor(actor, (db) => retryFailedEmails(db, actor));
    if (count === 0) return "Aucun envoi en échec à reprendre.";
    // La transaction est terminée : les messages remis en file peuvent partir.
    const outcome = await sendPendingEmails(actor.schoolId);
    return `${count} envoi(s) repris : ${outcome.sent} réussi(s), ${outcome.failed > 0 ? "un nouvel échec a interrompu la reprise" : "aucun nouvel échec"}.`;
  });
  revalidatePath("/parametres/emails");
  return result;
}

export async function emailPreferenceAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const wanted = text(form, "wanted") === "oui";
  const result = await act(async () => {
    await asActor(actor, (db) => setMyEmailPreference(db, actor, wanted));
    return wanted ? "Vous recevrez aussi vos notifications par e-mail." : "Vous ne recevrez plus de notifications par e-mail.";
  });
  revalidatePath("/notifications");
  return result;
}
