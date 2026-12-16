// Agent IA : fournisseur configurable côté serveur, avec repli local sans clé.

import { aiConfig } from "../env";
import { ClaudeProvider } from "./claude";
import { renderCirculaireTemplate, type CirculaireFacts } from "@/domain/circulaire";

/** Contrat minimal d'un fournisseur d'IA : il ne reçoit que des données minimisées. */
export interface AiProvider {
  readonly model: string;
  writeCirculaire(facts: CirculaireFacts): Promise<string>;
}

export type GeneratedDocument = {
  content: string;
  origin: "ia" | "gabarit";
  model: string | null;
  /** Message à afficher à l'utilisateur (par exemple « Généré sans IA »). */
  notice: string;
};

export function configuredProvider(): AiProvider | null {
  const config = aiConfig();
  if (config.provider === "claude") return new ClaudeProvider(config.apiKey, config.model);
  return null;
}

/**
 * Prépare une circulaire. Sans fournisseur configuré, ou si le service échoue,
 * le gabarit local prend le relais : l'application reste utilisable sans IA.
 */
export async function generateCirculaire(
  facts: CirculaireFacts,
  provider: AiProvider | null = configuredProvider(),
): Promise<GeneratedDocument> {
  if (!provider) {
    return {
      content: renderCirculaireTemplate(facts),
      origin: "gabarit",
      model: null,
      notice: "Généré sans IA, à partir du gabarit de l'application.",
    };
  }
  try {
    const content = await provider.writeCirculaire(facts);
    if (content.trim().length < 50) throw new Error("réponse vide");
    return {
      content: content.trim(),
      origin: "ia",
      model: provider.model,
      notice: "Proposition rédigée par l'agent IA : relisez-la avant de l'intégrer au dossier.",
    };
  } catch (error) {
    console.error("[ia] échec de la génération :", error instanceof Error ? error.message : "erreur inconnue");
    return {
      content: renderCirculaireTemplate(facts),
      origin: "gabarit",
      model: null,
      notice: "Le service d'IA n'a pas répondu. Document généré sans IA, à partir du gabarit de l'application.",
    };
  }
}
