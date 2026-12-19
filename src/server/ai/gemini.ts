// Connecteur Google Gemini (API REST « generateContent »). Appelé uniquement
// côté serveur. Mêmes consignes et mêmes données réduites que les autres
// fournisseurs : voir prompts.ts et payload.ts.

import type { AiProvider, DocumentRequest, RewriteMode, TaskContext } from "./index";
import { DOCUMENT_PROMPTS, PING_PROMPT, rewriteSystem, TASKS_SYSTEM, wrapData } from "./prompts";
import { ROLES } from "@/domain/referentiel";

/** Alias tenu à jour par Google vers son modèle « Flash » courant ; AI_MODEL permet d'en choisir un autre. */
export const GEMINI_DEFAULT_MODEL = "gemini-flash-latest";
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta";

/** Schéma de réponse au format attendu par Gemini (sous-ensemble d'OpenAPI). */
const TASKS_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    taches: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          titre: { type: "STRING" },
          description: { type: "STRING" },
          jours_avant: { type: "INTEGER", nullable: true },
          role: { type: "STRING", nullable: true, enum: [...ROLES] },
        },
        required: ["titre", "description"],
      },
    },
  },
  required: ["taches"],
};

export class GeminiError extends Error {
  constructor(
    message: string,
    /** Code de statut renvoyé par Google (« RESOURCE_EXHAUSTED », « FAILED_PRECONDITION »…), ou nature locale de l'échec. */
    readonly status: string,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

/** Explication lisible d'un refus, sans jamais reprendre la clé ni le contenu envoyé. */
export function explainGeminiFailure(httpStatus: number, status: string, message: string): string {
  const text = message.toLowerCase();
  if (status === "API_KEY_INVALID" || text.includes("api key not valid")) return "La clé GEMINI_API_KEY n'est pas valide.";
  if (text.includes("location is not supported") || text.includes("not available in your country")) {
    return "Google refuse les appels venant de la région où tourne le serveur : l'offre gratuite n'y est pas proposée.";
  }
  if (httpStatus === 429 || status === "RESOURCE_EXHAUSTED") return "Le quota de l'offre Gemini est atteint pour le moment.";
  if (httpStatus === 404 || status === "NOT_FOUND") return "Le modèle demandé (AI_MODEL) n'existe pas ou n'est pas accessible avec cette clé.";
  if (httpStatus === 403 || status === "PERMISSION_DENIED") return "Google refuse cette clé pour l'API Gemini (clé restreinte ou API non activée).";
  if (httpStatus >= 500) return "Le service Gemini est momentanément indisponible.";
  return `Gemini a refusé la demande (${status || httpStatus}).`;
}

/**
 * Une clé recopiée à la main ou depuis un affichage masqué (« AIza…abcd ») porte
 * souvent un espace, un retour à la ligne ou un caractère non ASCII : l'appel ne
 * part alors même pas. Mieux vaut le dire que laisser croire à une panne.
 */
export function geminiKeyProblem(apiKey: string): string | null {
  if (/^[\x21-\x7E]+$/.test(apiKey)) return null;
  return "La clé GEMINI_API_KEY contient un caractère inattendu (espace, retour à la ligne, « … » ou « • ») : recopiez-la en entier avec le bouton de copie de Google AI Studio.";
}

/** Nature d'un échec réseau, limitée à un code technique sans donnée ni secret. */
function networkFailure(error: unknown): GeminiError {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new GeminiError("Le service Gemini n'a pas répondu dans le délai d'une minute.", "DELAI_DEPASSE");
  }
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  const code = typeof cause?.code === "string" && /^[A-Z0-9_]{3,40}$/.test(cause.code) ? cause.code : "";
  return new GeminiError(`Le service Gemini est injoignable depuis le serveur${code ? ` (${code})` : ""}.`, "INJOIGNABLE");
}

type GenerateResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string; details?: { reason?: string }[] };
};

export class GeminiProvider implements AiProvider {
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  /** `baseUrl` ne sert qu'aux tests, avec un service simulé en local. */
  constructor(apiKey: string, model?: string, baseUrl: string = GEMINI_API_URL) {
    this.apiKey = apiKey;
    this.model = (model ?? GEMINI_DEFAULT_MODEL).replace(/^models\//, "");
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(this.model)) throw new GeminiError("Nom de modèle invalide (AI_MODEL).", "MODELE_INVALIDE");
  }

  private async complete(system: string, user: string, json?: Record<string, unknown>): Promise<string> {
    const keyProblem = geminiKeyProblem(this.apiKey);
    if (keyProblem) throw new GeminiError(keyProblem, "CLE_MAL_FORMEE");
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/models/${this.model}:generateContent`, {
        method: "POST",
        // La clé voyage dans un en-tête, jamais dans l'adresse (qui finit dans les journaux).
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: json ? { responseMimeType: "application/json", responseSchema: json } : {},
        }),
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      throw networkFailure(error);
    }
    const body = (await response.json().catch(() => null)) as GenerateResponse | null;
    if (!response.ok || !body) {
      const status = body?.error?.details?.find((d) => d.reason)?.reason ?? body?.error?.status ?? "";
      throw new GeminiError(explainGeminiFailure(response.status, status, body?.error?.message ?? ""), status || String(response.status));
    }
    if (body.promptFeedback?.blockReason) throw new GeminiError("Demande refusée par le modèle.", body.promptFeedback.blockReason);
    const candidate = body.candidates?.[0];
    if (candidate?.finishReason === "MAX_TOKENS") throw new GeminiError("Réponse tronquée.", "MAX_TOKENS");
    if (candidate?.finishReason && candidate.finishReason !== "STOP") {
      throw new GeminiError("Demande refusée par le modèle.", candidate.finishReason);
    }
    let text = "";
    for (const part of candidate?.content?.parts ?? []) {
      if (typeof part.text === "string" && !part.thought) text += part.text;
    }
    return text;
  }

  writeDocument(kind: DocumentRequest, data: Record<string, unknown>): Promise<string> {
    const prompt = DOCUMENT_PROMPTS[kind];
    return this.complete(prompt.system, wrapData(JSON.stringify(data, null, 2), prompt.request));
  }

  async proposeTasks(context: TaskContext): Promise<unknown[]> {
    const text = await this.complete(
      TASKS_SYSTEM,
      wrapData(JSON.stringify(context, null, 2), "Propose la checklist de préparation."),
      TASKS_RESPONSE_SCHEMA,
    );
    const parsed: unknown = JSON.parse(text);
    const tasks = (parsed as { taches?: unknown }).taches;
    return Array.isArray(tasks) ? tasks : [];
  }

  rewrite(selection: string, mode: RewriteMode): Promise<string> {
    return this.complete(rewriteSystem(mode), wrapData(selection, "Reformule ce passage."));
  }

  async ping(): Promise<void> {
    const text = await this.complete(PING_PROMPT.system, PING_PROMPT.user);
    if (text.trim() === "") throw new GeminiError("Réponse vide.", "VIDE");
  }
}
