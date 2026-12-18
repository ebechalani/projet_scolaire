"use server";

import { unstable_rethrow } from "next/navigation";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { prepareEventProgramme } from "@/server/services/events";

export type PreparedProgramme =
  | { ok: true; title: string; content: string; origin: "ia" | "gabarit"; model: string | null; notice: string }
  | { ok: false; error: string };

/** « Rédiger le programme » d'un événement : une proposition, jamais enregistrée ni diffusée. */
export async function prepareEventProgrammeAction(eventId: string): Promise<PreparedProgramme> {
  const actor = await requireActor();
  try {
    const result = await asActor(actor, (db) => prepareEventProgramme(db, actor, eventId));
    return { ok: true, ...result };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("[programme]", error instanceof Error ? error.message : "erreur inconnue");
    return { ok: false, error: "La préparation du programme a échoué." };
  }
}
