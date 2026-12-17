// Lecture centralisée de la configuration. Aucun secret n'est journalisé.
import { readSslSetting, type SslSetting } from "./db-connection";

function read(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : undefined;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Connexion avec identités fictives : uniquement hors production.
 * Si la variable est positionnée en production, l'application refuse de servir
 * la connexion fictive ET signale l'erreur de configuration.
 */
export function devLoginEnabled(): boolean {
  if (read("AUTH_DEV_LOGIN") !== "true") return false;
  if (isProduction()) return false;
  return true;
}

export function devLoginMisconfigured(): boolean {
  return read("AUTH_DEV_LOGIN") === "true" && isProduction();
}

export function appUrl(): string {
  return (read("APP_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
}

export type MicrosoftConfig = {
  clientId: string;
  clientSecret: string;
  authority: string;
};

export function microsoftConfig(): MicrosoftConfig | null {
  const clientId = read("MICROSOFT_CLIENT_ID");
  const clientSecret = read("MICROSOFT_CLIENT_SECRET");
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    authority: read("MICROSOFT_AUTHORITY") ?? "https://login.microsoftonline.com/organizations/v2.0",
  };
}

/** Identités « tenantId:objectId » désignées super-administrateurs par configuration. */
export function platformAdminIdentities(): Set<string> {
  const raw = read("PLATFORM_ADMINS") ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[^:\s]+:[^:\s]+$/.test(s)),
  );
}

export function isPlatformAdminIdentity(tenantId: string, objectId: string): boolean {
  return platformAdminIdentities().has(`${tenantId}:${objectId}`.toLowerCase());
}

export type AiConfig = { provider: "claude"; apiKey: string; model?: string } | { provider: "aucun" };

export function aiConfig(): AiConfig {
  const provider = (read("AI_PROVIDER") ?? "aucun").toLowerCase();
  const apiKey = read("ANTHROPIC_API_KEY");
  // Pendant les tests automatisés, aucun envoi externe n'est autorisé.
  if (process.env.NODE_ENV === "test") return { provider: "aucun" };
  if (provider === "claude" && apiKey) return { provider: "claude", apiKey, model: read("AI_MODEL") };
  return { provider: "aucun" };
}

export function databaseUrl(): string {
  const url = read("DATABASE_URL");
  if (!url) throw new Error("DATABASE_URL n'est pas défini (voir .env.example).");
  return url;
}

/** « require », « disable » ou, par défaut, chiffrement dès que la base n'est pas locale. */
export function databaseSsl(): SslSetting {
  return readSslSetting(read("DATABASE_SSL"));
}

export type EmailConfig =
  | { provider: "smtp"; host: string; port: number; secure: boolean; user?: string; password?: string; from: string }
  /** Hors production uniquement : l'e-mail est écrit dans le journal du serveur, jamais envoyé. */
  | { provider: "console"; from: string }
  | { provider: "aucun" };

export function emailConfig(): EmailConfig {
  // Pendant les tests automatisés, aucun envoi externe n'est autorisé.
  if (process.env.NODE_ENV === "test") return { provider: "aucun" };
  const provider = (read("EMAIL_PROVIDER") ?? "aucun").toLowerCase();
  const from = read("EMAIL_FROM");
  if (provider === "console" && !isProduction()) return { provider: "console", from: from ?? "projets-scolaires@localhost" };
  if (provider === "smtp") {
    const host = read("SMTP_HOST");
    if (!host || !from) return { provider: "aucun" };
    const port = Number(read("SMTP_PORT") ?? 587);
    return {
      provider: "smtp",
      host,
      port: Number.isInteger(port) && port > 0 ? port : 587,
      secure: read("SMTP_SECURE") === "true",
      user: read("SMTP_USER"),
      password: read("SMTP_PASSWORD"),
      from,
    };
  }
  return { provider: "aucun" };
}

/** Jeton attendu par la tâche planifiée (/api/cron). Sans lui, la route est fermée. */
export function cronSecret(): string | null {
  return read("CRON_SECRET") ?? null;
}
