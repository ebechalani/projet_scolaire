// Chargement d'un dossier pour les pages Next.js (une seule lecture par requête).

import { cache } from "react";
import { notFound } from "next/navigation";
import { asActor } from "./actor";
import { requireActor } from "./auth/session";
import { AppError } from "./errors";
import { getDossier, type Dossier } from "./services/workflow";
import type { Actor } from "./actor";

export const loadDossier = cache(async (projectId: string): Promise<{ actor: Actor; dossier: Dossier }> => {
  const actor = await requireActor();
  try {
    const dossier = await asActor(actor, (db) => getDossier(db, actor, projectId));
    return { actor, dossier };
  } catch (error) {
    // Dossier inexistant ou non autorisé : même réponse, sans indice.
    if (error instanceof AppError && (error.code === "introuvable" || error.code === "non_autorise")) notFound();
    throw error;
  }
});
