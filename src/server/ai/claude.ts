// Connecteur API Claude (SDK officiel). Appelé uniquement côté serveur.

import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider, DocumentRequest, RewriteMode, TaskContext } from "./index";
import { DOCUMENT_PROMPTS, PING_PROMPT, rewriteSystem, TASKS_SCHEMA, TASKS_SYSTEM, wrapData } from "./prompts";

const DEFAULT_MODEL = "claude-opus-5-5";

export class ClaudeProvider implements AiProvider {
  readonly model: string;
  private readonly client: Anthropic;

  constructor(apiKey: string, model?: string) {
    this.model = model ?? DEFAULT_MODEL;
    this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  }

  private async complete(system: string, user: string, format?: { type: "json_schema"; schema: Record<string, unknown> }): Promise<string> {
    const base = {
      model: this.model,
      max_tokens: 16000,
      output_config: format ? { effort: "low" as const, format } : { effort: "low" as const },
      system,
      messages: [{ role: "user" as const, content: user }],
    };
    // Sur le modèle par défaut, un refus de sécurité bascule côté serveur vers
    // un modèle de repli. Un modèle personnalisé (AI_MODEL) est appelé tel quel.
    const response =
      this.model === DEFAULT_MODEL
        ? await this.client.beta.messages.create({
            ...base,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          })
        : await this.client.messages.create(base);

    if (response.stop_reason === "refusal") throw new Error("demande refusée par le modèle");
    if (response.stop_reason === "max_tokens") throw new Error("réponse tronquée");
    let text = "";
    for (const block of response.content) {
      if (block.type === "text") text += block.text;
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
      { type: "json_schema", schema: TASKS_SCHEMA },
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
    if (text.trim() === "") throw new Error("réponse vide");
  }
}
