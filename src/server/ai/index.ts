// Agent IA : fournisseur configurable côté serveur, avec repli local sans clé.
// Chaque commande renvoie une PROPOSITION : rien n'est enregistré ici.

import { aiConfig } from "../env";
import { ClaudeProvider } from "./claude";
import { documentPayload } from "./payload";
import { renderTemplate, type DocumentFacts, type RewriteMode } from "@/domain/redaction";
import { proposeTasksLocally, sanitizeProposal, type TaskProposal } from "@/domain/taches";
import type { FicheData } from "@/domain/fiche";
import type { DocumentKind } from "@/domain/referentiel";

/** Contexte minimal transmis pour proposer des tâches : aucun nom, aucune note interne. */
export type TaskContext = {
  type_action: string;
  intitule: string;
  date_debut: string | null;
  date_fin: string | null;
  transport: string | null;
  hebergement_prevu: boolean;
  reunion_des_parents: "oui" | "non" | "non précisé";
  reservations: string;
  materiel: string;
  besoins_de_communication: boolean;
  nombre_de_cours_perturbes: number;
  intervenant_exterieur: boolean;
  participation_des_familles: boolean;
  taches_existantes: string[];
};

export { REWRITE_MODES, REWRITE_MODE_LABELS, type RewriteMode } from "@/domain/redaction";

/** Contrat d'un fournisseur d'IA : il ne reçoit que des données minimisées. */
export interface AiProvider {
  readonly model: string;
  /** `data` est déjà réduit au nécessaire selon le destinataire (voir payload.ts). */
  writeDocument(kind: DocumentKind, data: Record<string, unknown>): Promise<string>;
  proposeTasks(context: TaskContext): Promise<unknown[]>;
  rewrite(selection: string, mode: RewriteMode): Promise<string>;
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

function logFailure(command: string, error: unknown): void {
  // Jamais le contenu de la demande : seulement la nature de l'échec.
  console.error(`[ia] échec (${command}) :`, error instanceof Error ? error.message : "erreur inconnue");
}

/**
 * « Préparer un document ». Sans fournisseur configuré, ou si le service
 * échoue, le gabarit local prend le relais : l'application reste utilisable.
 */
export async function generateDocument(
  kind: DocumentKind,
  facts: DocumentFacts,
  provider: AiProvider | null = configuredProvider(),
): Promise<GeneratedDocument> {
  const template = (notice: string): GeneratedDocument => ({ content: renderTemplate(kind, facts), origin: "gabarit", model: null, notice });
  if (!provider) return template("Généré sans IA, à partir du gabarit de l'application.");
  try {
    const content = await provider.writeDocument(kind, documentPayload(kind, facts));
    if (content.trim().length < 30) throw new Error("réponse vide");
    return {
      content: content.trim(),
      origin: "ia",
      model: provider.model,
      notice: "Proposition rédigée par l'agent IA : relisez-la avant de l'intégrer au dossier.",
    };
  } catch (error) {
    logFailure("document", error);
    return template("Le service d'IA n'a pas répondu. Document généré sans IA, à partir du gabarit de l'application.");
  }
}

export type GeneratedTasks = { proposals: TaskProposal[]; origin: "ia" | "regles"; model: string | null; notice: string };

export function taskContext(f: FicheData, typeLabel: string, existing: string[]): TaskContext {
  return {
    type_action: typeLabel,
    intitule: f.title.trim(),
    date_debut: f.startDate,
    date_fin: f.endDate,
    transport: f.transport.trim() || null,
    hebergement_prevu: f.hebergement.trim() !== "",
    reunion_des_parents: f.reunionParents === "oui" ? "oui" : f.reunionParents === "non" ? "non" : "non précisé",
    reservations: f.reservations.trim().slice(0, 500),
    materiel: f.materiel.trim().slice(0, 500),
    besoins_de_communication: f.communication.trim() !== "",
    nombre_de_cours_perturbes: f.perturbations.length,
    intervenant_exterieur: f.intervenants.trim() !== "",
    participation_des_familles: f.budgetLines.some((l) => l.payer === "familles"),
    taches_existantes: existing.slice(0, 40),
  };
}

/** « Proposer les tâches ». Les échéances sont calculées localement, jamais inventées. */
export async function generateTasks(
  f: FicheData,
  typeLabel: string,
  existing: string[],
  provider: AiProvider | null = configuredProvider(),
): Promise<GeneratedTasks> {
  const known = new Set(existing.map((t) => t.trim().toLowerCase()));
  const fresh = (list: TaskProposal[]) => list.filter((p) => !known.has(p.title.trim().toLowerCase()));
  const local = (notice: string): GeneratedTasks => ({ proposals: fresh(proposeTasksLocally(f)), origin: "regles", model: null, notice });
  if (!provider) return local("Elles découlent du type d'action et de la fiche, selon les règles de l'application.");
  try {
    const raw = await provider.proposeTasks(taskContext(f, typeLabel, existing));
    const proposals = raw.map((r) => sanitizeProposal(r, f.startDate)).filter((p): p is TaskProposal => p !== null).slice(0, 15);
    if (proposals.length === 0) throw new Error("aucune proposition exploitable");
    return {
      proposals: fresh(proposals),
      origin: "ia",
      model: provider.model,
      notice: "Modifiez, complétez ou supprimez chacune avant de l'accepter.",
    };
  } catch (error) {
    logFailure("tâches", error);
    return local("Le service d'IA n'a pas répondu : elles découlent du type d'action et de la fiche, selon les règles de l'application.");
  }
}

/** Reformulation d'une sélection : uniquement avec un fournisseur d'IA configuré. */
export async function rewriteSelection(
  selection: string,
  mode: RewriteMode,
  provider: AiProvider | null = configuredProvider(),
): Promise<{ text: string; model: string } | null> {
  if (!provider) return null;
  const text = (await provider.rewrite(selection, mode)).trim();
  if (text === "") throw new Error("réponse vide");
  return { text, model: provider.model };
}
