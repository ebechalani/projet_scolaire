// Enveloppe commune des actions serveur : traduit les erreurs métier en messages.

import { unstable_rethrow } from "next/navigation";
import { AppError } from "./errors";
import { IncompleteError } from "./services/workflow";
import type { Missing } from "@/domain/fiche";

export type ActionState = {
  ok?: string;
  error?: string;
  missing?: Missing[];
  /** Jeton changeant à chaque réponse, pour réinitialiser un formulaire. */
  at?: number;
} | null;

export async function act(fn: () => Promise<string | void>): Promise<ActionState> {
  try {
    const message = await fn();
    return { ok: message ?? "Enregistré.", at: Date.now() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof IncompleteError) {
      return { error: "La fiche est incomplète : corrigez les points signalés avant de la déposer.", missing: error.missing, at: Date.now() };
    }
    if (error instanceof AppError) return { error: error.message, at: Date.now() };
    console.error("[action]", error);
    return { error: "Une erreur inattendue s'est produite. Votre saisie n'a pas été enregistrée.", at: Date.now() };
  }
}

export function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

export function list(form: FormData, key: string): string[] {
  return form.getAll(key).filter((v): v is string => typeof v === "string" && v !== "");
}

export function numberOrNull(form: FormData, key: string): number | null {
  const raw = text(form, key).replace(",", ".").trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Chemin interne sûr pour une redirection (jamais d'adresse externe). */
export function safePath(value: string, fallback: string): string {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return value;
}
