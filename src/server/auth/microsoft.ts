// Connexion Microsoft 365 : Microsoft Entra ID via OpenID Connect
// (flux « authorization code » avec PKCE, état et nonce), à l'aide de la
// bibliothèque oauth4webapi.

import * as oauth from "oauth4webapi";
import type { VerifiedProfile } from "./identity";
import { appUrl, isProduction, microsoftConfig, type MicrosoftConfig } from "../env";

/** Organisation des comptes Microsoft personnels : refusée (comptes professionnels ou scolaires uniquement). */
const CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Points d'extension internes d'oauth4webapi prévus pour les émetteurs
// multi-organisations (l'émetteur Microsoft contient « {tenantid} »).
const internals = oauth as unknown as { _nodiscoverycheck: symbol; _expectedIssuer: symbol };

export type PendingLogin = {
  state: string;
  nonce: string;
  codeVerifier: string;
  /** Page à ouvrir après la connexion (chemin interne uniquement). */
  next: string;
  /**
   * Présent pour une lecture de l'annuaire par l'administrateur local (import de
   * membres) : ce passage n'ouvre aucune session et ne sert qu'à cette lecture.
   */
  directory?: { groupId?: string; query?: string };
};

/** Autorisations déléguées de lecture de l'annuaire, demandées uniquement pour l'import de membres. */
export const DIRECTORY_SCOPES = "GroupMember.Read.All User.ReadBasic.All";

export class MicrosoftLoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MicrosoftLoginError";
  }
}

export function redirectUri(): string {
  return `${appUrl()}/api/auth/microsoft/callback`;
}

type Discovered = { as: oauth.AuthorizationServer; insecure: boolean; at: number };
const cache = new Map<string, Discovered>();

async function discover(config: MicrosoftConfig): Promise<Discovered> {
  const cached = cache.get(config.authority);
  if (cached && Date.now() - cached.at < 3600_000) return cached;

  const authority = new URL(config.authority);
  // HTTP n'est toléré que pour un émetteur de test local, jamais en production.
  const insecure =
    authority.protocol === "http:" && ["localhost", "127.0.0.1"].includes(authority.hostname) && !isProduction();
  if (authority.protocol !== "https:" && !insecure) {
    throw new MicrosoftLoginError("MICROSOFT_AUTHORITY doit être une adresse https.");
  }
  const response = await oauth.discoveryRequest(authority, {
    algorithm: "oidc",
    [oauth.allowInsecureRequests]: insecure,
  });
  const as = await oauth.processDiscoveryResponse(internals._nodiscoverycheck as unknown as URL, response);

  // L'émetteur annoncé doit être l'autorité elle-même, ou son gabarit multi-organisation.
  const templated = as.issuer.includes("{tenantid}");
  if (templated) {
    const pattern = as.issuer.replace("{tenantid}", "TENANT");
    if (new URL(pattern).origin !== authority.origin) {
      throw new MicrosoftLoginError("L'émetteur annoncé ne correspond pas à l'autorité configurée.");
    }
    (as as unknown as Record<symbol, unknown>)[internals._expectedIssuer] = (result: {
      claims: { tid?: unknown };
    }) => {
      const tid = typeof result.claims.tid === "string" ? result.claims.tid : "";
      if (!GUID.test(tid)) throw new MicrosoftLoginError("Le jeton ne précise pas d'organisation Microsoft valide.");
      return as.issuer.replace("{tenantid}", tid);
    };
  } else if (new URL(as.issuer).href !== authority.href) {
    throw new MicrosoftLoginError("L'émetteur annoncé ne correspond pas à l'autorité configurée.");
  }

  const discovered = { as, insecure, at: Date.now() };
  cache.set(config.authority, discovered);
  return discovered;
}

/**
 * Page d'arrivée après la connexion. Une personne rattachée à un seul
 * établissement utilisable y entre directement ; sans espace actif (aucun
 * établissement, ou plusieurs entre lesquels choisir), la page d'accueil
 * renvoie d'elle-même vers « Mon accès ».
 */
export const DEFAULT_LANDING = "/accueil";

function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return DEFAULT_LANDING;
  return next;
}

/** Prépare la redirection vers Microsoft. Seules les autorisations « openid profile email » sont demandées. */
export async function beginLogin(next?: string | null): Promise<{ url: string; pending: PendingLogin }> {
  const config = microsoftConfig();
  if (!config) throw new MicrosoftLoginError("La connexion Microsoft 365 n'est pas configurée sur ce serveur.");
  const { as } = await discover(config);
  if (!as.authorization_endpoint) throw new MicrosoftLoginError("Point d'autorisation Microsoft introuvable.");

  const pending: PendingLogin = {
    state: oauth.generateRandomState(),
    nonce: oauth.generateRandomNonce(),
    codeVerifier: oauth.generateRandomCodeVerifier(),
    next: safeNext(next),
  };
  const url = new URL(as.authorization_endpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("code_challenge", await oauth.calculatePKCECodeChallenge(pending.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", pending.state);
  url.searchParams.set("nonce", pending.nonce);
  url.searchParams.set("prompt", "select_account");
  return { url: url.href, pending };
}

/**
 * Prépare la lecture de l'annuaire par l'administrateur local. Les
 * autorisations supplémentaires ne sont demandées qu'ici, jamais à la connexion
 * ordinaire. Le compte attendu est celui de la personne déjà connectée.
 */
export async function beginDirectoryAccess(input: {
  loginHint: string;
  next: string;
  groupId?: string;
  query?: string;
}): Promise<{ url: string; pending: PendingLogin }> {
  const config = microsoftConfig();
  if (!config) throw new MicrosoftLoginError("La connexion Microsoft 365 n'est pas configurée sur ce serveur.");
  const { as } = await discover(config);
  if (!as.authorization_endpoint) throw new MicrosoftLoginError("Point d'autorisation Microsoft introuvable.");

  const pending: PendingLogin = {
    state: oauth.generateRandomState(),
    nonce: oauth.generateRandomNonce(),
    codeVerifier: oauth.generateRandomCodeVerifier(),
    next: safeNext(input.next),
    directory: {
      ...(input.groupId ? { groupId: input.groupId.slice(0, 64) } : {}),
      ...(input.query ? { query: input.query.slice(0, 80) } : {}),
    },
  };
  const url = new URL(as.authorization_endpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", `openid profile email ${DIRECTORY_SCOPES}`);
  url.searchParams.set("code_challenge", await oauth.calculatePKCECodeChallenge(pending.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", pending.state);
  url.searchParams.set("nonce", pending.nonce);
  url.searchParams.set("login_hint", input.loginHint);
  return { url: url.href, pending };
}

/**
 * Termine la connexion : échange du code, validation du jeton d'identité
 * (signature, émetteur de l'organisation, audience, nonce, expiration), puis
 * extraction des identifiants stables (organisation « tid », personne « oid »).
 */
export async function completeLogin(callbackUrl: URL, pending: PendingLogin): Promise<VerifiedProfile> {
  return (await exchange(callbackUrl, pending)).profile;
}

/**
 * Termine une lecture de l'annuaire : mêmes vérifications que la connexion,
 * plus le jeton d'accès à Microsoft Graph. Ce jeton ne doit être ni enregistré
 * ni journalisé par l'appelant.
 */
export async function completeDirectoryAccess(
  callbackUrl: URL,
  pending: PendingLogin,
): Promise<{ profile: VerifiedProfile; accessToken: string }> {
  // Refus explicite de Microsoft (consentement absent ou refusé) : message utile plutôt qu'un code.
  const refusal = callbackUrl.searchParams.get("error");
  if (refusal && ["access_denied", "consent_required", "interaction_required", "invalid_scope"].includes(refusal)) {
    throw new MicrosoftLoginError(
      "Microsoft n'a pas autorisé la lecture de l'annuaire. L'administrateur Microsoft 365 de l'établissement doit d'abord accorder à l'application les autorisations « GroupMember.Read.All » et « User.ReadBasic.All ».",
    );
  }
  const { profile, accessToken } = await exchange(callbackUrl, pending);
  if (!accessToken) throw new MicrosoftLoginError("Microsoft n'a pas fourni de jeton de lecture de l'annuaire.");
  return { profile, accessToken };
}

async function exchange(callbackUrl: URL, pending: PendingLogin): Promise<{ profile: VerifiedProfile; accessToken: string }> {
  const config = microsoftConfig();
  if (!config) throw new MicrosoftLoginError("La connexion Microsoft 365 n'est pas configurée sur ce serveur.");
  const { as, insecure } = await discover(config);
  const client: oauth.Client = { client_id: config.clientId };

  let claims: oauth.IDToken;
  let accessToken = "";
  try {
    const params = oauth.validateAuthResponse(as, client, callbackUrl, pending.state);
    const response = await oauth.authorizationCodeGrantRequest(
      as,
      client,
      oauth.ClientSecretPost(config.clientSecret),
      params,
      redirectUri(),
      pending.codeVerifier,
      { [oauth.allowInsecureRequests]: insecure },
    );
    const result = await oauth.processAuthorizationCodeResponse(as, client, response, {
      expectedNonce: pending.nonce,
      requireIdToken: true,
    });
    await oauth.validateApplicationLevelSignature(as, response, { [oauth.allowInsecureRequests]: insecure });
    const validated = oauth.getValidatedIdTokenClaims(result);
    if (!validated) throw new MicrosoftLoginError("Jeton d'identité absent.");
    claims = validated;
    accessToken = typeof result.access_token === "string" ? result.access_token : "";
  } catch (error) {
    if (error instanceof MicrosoftLoginError) throw error;
    const detail = error instanceof Error ? error.message : "erreur inconnue";
    throw new MicrosoftLoginError(`La vérification de l'identité Microsoft a échoué (${detail}).`);
  }

  const tid = typeof claims.tid === "string" ? claims.tid.toLowerCase() : "";
  const oid = typeof claims.oid === "string" ? claims.oid.toLowerCase() : "";
  if (!GUID.test(tid) || !GUID.test(oid)) {
    throw new MicrosoftLoginError("Le compte Microsoft ne fournit pas d'identifiants d'organisation exploitables.");
  }
  if (tid === CONSUMER_TENANT) {
    throw new MicrosoftLoginError(
      "Les comptes Microsoft personnels ne sont pas acceptés : utilisez votre compte professionnel ou scolaire.",
    );
  }
  const email = typeof claims.preferred_username === "string" ? claims.preferred_username.trim().toLowerCase() : "";
  if (!email.includes("@")) {
    throw new MicrosoftLoginError("Le compte Microsoft ne fournit pas d'adresse professionnelle.");
  }
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : email;
  return { profile: { msTenantId: tid, msObjectId: oid, email, displayName: name.slice(0, 200) }, accessToken };
}

/** Réservé aux tests : oublie les métadonnées mémorisées. */
export function resetDiscoveryCache(): void {
  cache.clear();
}
