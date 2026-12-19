// Agent IA : fournisseur configurable côté serveur, avec repli local sans clé.
// Chaque commande renvoie une PROPOSITION : rien n'est enregistré ici.

import { aiConfig, aiMisconfigured } from "../env";
import { ClaudeProvider } from "./claude";
import { GeminiError, geminiKeyProblem, GeminiProvider } from "./gemini";
import { documentPayload } from "./payload";
import { renderTemplate, type DocumentFacts, type RewriteMode } from "@/domain/redaction";
import { proposeTasksLocally, sanitizeProposal, type TaskProposal } from "@/domain/taches";
import type { FicheData } from "@/domain/fiche";
import { COMMUNICATION_NEED_LABELS, type DocumentKind } from "@/domain/referentiel";

/** Contexte minimal transmis pour proposer des tâches : aucun nom, aucune note interne. */
export type TaskContext = {
  type_action: string;
  intitule: string;
  date_debut: string | null;
  date_fin: string | null;
  /** La date n'est pas encore fixée : la fixer fait partie des tâches. */
  date_a_confirmer: boolean;
  periode_envisagee: string;
  rattachee_a_un_evenement: boolean;
  lieu: string;
  salle_reservee: boolean;
  transport: string | null;
  hebergement_prevu: boolean;
  reunion_des_parents: "oui" | "non" | "non précisé";
  reservations: string;
  materiel: string;
  informatique: string;
  locaux: string;
  documents_attendus: string;
  /** Besoins cochés dans la fiche (affiche, photos, circulaire…). */
  besoins_de_communication: string[];
  precisions_communication: string;
  note_interne_a_diffuser: boolean;
  formation_du_personnel: boolean;
  effectif_previsionnel: number | null;
  nombre_d_accompagnateurs: number;
  nombre_de_cours_perturbes: number;
  intervenant_exterieur: boolean;
  participation_des_familles: boolean;
  taches_existantes: string[];
};

export { REWRITE_MODES, REWRITE_MODE_LABELS, type RewriteMode } from "@/domain/redaction";

/** Documents qu'un fournisseur sait rédiger : ceux d'un dossier, et le programme d'un événement. */
export type DocumentRequest = DocumentKind | "programme_evenement";

/** Contrat d'un fournisseur d'IA : il ne reçoit que des données minimisées. */
export interface AiProvider {
  readonly model: string;
  /** `data` est déjà réduit au nécessaire selon le destinataire (voir payload.ts). */
  writeDocument(kind: DocumentRequest, data: Record<string, unknown>): Promise<string>;
  proposeTasks(context: TaskContext): Promise<unknown[]>;
  rewrite(selection: string, mode: RewriteMode): Promise<string>;
  /** Essai de connexion sans aucune donnée de l'établissement. */
  ping(): Promise<void>;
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
  if (config.provider === "gemini") return new GeminiProvider(config.apiKey, config.model);
  return null;
}

export type AiStatus = {
  provider: "claude" | "gemini" | "aucun";
  providerLabel: string;
  model: string | null;
  /** Réglage incohérent (fournisseur demandé sans clé, valeur inconnue). */
  problem: string | null;
};

const PROVIDER_LABELS = { claude: "Claude (Anthropic)", gemini: "Gemini (Google)", aucun: "Aucun" } as const;

/** État du branchement, sans aucun secret. */
export function aiStatus(): AiStatus {
  const config = aiConfig();
  let model: string | null = null;
  let problem = aiMisconfigured();
  try {
    model = configuredProvider()?.model ?? null;
    // Clé mal recopiée : signalée dès l'affichage de la page, sans attendre un essai.
    if (config.provider === "gemini") problem ??= geminiKeyProblem(config.apiKey);
  } catch (error) {
    problem = error instanceof Error ? error.message : "Réglage de l'IA invalide.";
  }
  return { provider: config.provider, providerLabel: PROVIDER_LABELS[config.provider], model, problem };
}

export type AiTestResult = { ok: true; model: string } | { ok: false; message: string };

/**
 * « Tester la connexion » : une question sans aucune donnée de l'établissement.
 * Le message d'échec n'expose ni la clé ni la réponse brute du fournisseur.
 */
export async function testAiConnection(provider?: AiProvider | null): Promise<AiTestResult> {
  let target: AiProvider | null;
  try {
    target = provider === undefined ? configuredProvider() : provider;
  } catch (error) {
    return { ok: false, message: error instanceof GeminiError ? error.message : "Réglage de l'IA invalide." };
  }
  if (!target) return { ok: false, message: aiMisconfigured() ?? "Aucun fournisseur d'IA n'est configuré sur ce serveur." };
  try {
    await target.ping();
    return { ok: true, model: target.model };
  } catch (error) {
    logFailure("essai de connexion", error);
    if (error instanceof GeminiError) return { ok: false, message: error.message };
    const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 0;
    if (status === 401 || status === 403) return { ok: false, message: "La clé du fournisseur d'IA est refusée." };
    if (status === 404) return { ok: false, message: "Le modèle demandé (AI_MODEL) n'existe pas ou n'est pas accessible avec cette clé." };
    if (status === 429) return { ok: false, message: "Le quota du fournisseur d'IA est atteint pour le moment." };
    return { ok: false, message: "Le service d'IA n'a pas répondu." };
  }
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
    date_a_confirmer: f.datePending,
    periode_envisagee: f.datePending ? f.datePendingNote.trim().slice(0, 300) : "",
    rattachee_a_un_evenement: f.eventId !== null,
    lieu: f.location.trim().slice(0, 300),
    salle_reservee: f.roomId !== null,
    transport: f.transport.trim() || null,
    hebergement_prevu: f.hebergement.trim() !== "",
    reunion_des_parents: f.reunionParents === "oui" ? "oui" : f.reunionParents === "non" ? "non" : "non précisé",
    reservations: f.reservations.trim().slice(0, 500),
    materiel: f.materiel.trim().slice(0, 500),
    informatique: f.informatique.trim().slice(0, 500),
    locaux: f.locaux.trim().slice(0, 500),
    documents_attendus: f.documentsAttendus.trim().slice(0, 500),
    besoins_de_communication: f.communicationNeeds.map((n) => COMMUNICATION_NEED_LABELS[n]),
    precisions_communication: f.communication.trim().slice(0, 500),
    // Le contenu de la note interne n'est pas transmis : seulement le fait qu'elle est à diffuser.
    note_interne_a_diffuser: f.infoInterne.trim() !== "" || f.communicationNeeds.includes("note_interne"),
    formation_du_personnel: f.formation !== "aucune",
    effectif_previsionnel: f.headcount,
    nombre_d_accompagnateurs: f.accompanistIds.length,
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
      notice: "Elles sont déduites de ce que la fiche contient. Modifiez, complétez ou écartez chacune avant de l'accepter.",
    };
  } catch (error) {
    logFailure("tâches", error);
    return local("Le service d'IA n'a pas répondu : elles découlent du type d'action et de la fiche, selon les règles de l'application.");
  }
}

/**
 * Programme d'un événement. `payload` ne contient que des informations de
 * niveau « calendrier » ; `template` est le programme établi sans IA.
 */
export async function generateEventProgramme(
  payload: Record<string, unknown>,
  template: string,
  provider: AiProvider | null = configuredProvider(),
): Promise<GeneratedDocument> {
  const local = (notice: string): GeneratedDocument => ({ content: template, origin: "gabarit", model: null, notice });
  if (!provider) return local("Il reprend les actions du calendrier, dans l'ordre chronologique.");
  try {
    const content = await provider.writeDocument("programme_evenement", payload);
    if (content.trim().length < 30) throw new Error("réponse vide");
    return {
      content: content.trim(),
      origin: "ia",
      model: provider.model,
      notice: "Proposition mise en forme par l'agent IA : vérifiez dates, horaires et lieux avant toute diffusion.",
    };
  } catch (error) {
    logFailure("programme d'événement", error);
    return local("Le service d'IA n'a pas répondu : le programme reprend les actions du calendrier, dans l'ordre chronologique.");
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
