// Lecture de l'annuaire Microsoft 365 (Microsoft Graph) pour l'import de membres.
// Lecture seule. Le jeton d'accès est celui de l'administrateur local, obtenu à
// l'instant ; il n'est jamais enregistré ni journalisé.
//
// Tout ce que renvoie l'annuaire (noms de groupes, de personnes) est traité
// comme une donnée : jamais interprété, jamais exécuté.

import { isProduction } from "../env";
import { isEmail, type ImportEntry } from "@/domain/import-membres";

export type DirectoryGroup = { id: string; name: string; mail: string | null };

/** Au-delà, le groupe est refusé : il ne s'agit plus d'une équipe mais d'une population. */
export const GROUP_MAX_MEMBERS = 300;
const GROUPS_MAX = 200;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class GraphError extends Error {
  constructor(
    message: string,
    readonly kind: "autorisation" | "introuvable" | "trop_grand" | "indisponible",
  ) {
    super(message);
    this.name = "GraphError";
  }
}

export function graphBaseUrl(): string {
  const raw = (process.env.MICROSOFT_GRAPH_URL ?? "").trim() || "https://graph.microsoft.com/v1.0";
  const url = new URL(raw);
  // HTTP n'est toléré que pour un annuaire simulé en local, jamais en production.
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && !isProduction();
  if (url.protocol !== "https:" && !local) throw new GraphError("MICROSOFT_GRAPH_URL doit être une adresse https.", "indisponible");
  return url.href.replace(/\/+$/, "");
}

const CONSENT_HINT =
  "L'administrateur Microsoft 365 de l'établissement doit d'abord accorder à l'application les autorisations de lecture des groupes (« GroupMember.Read.All » et « User.ReadBasic.All »).";

async function get(token: string, url: string, headers: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const base = graphBaseUrl();
  // Une adresse de page suivante ne doit jamais emmener le jeton vers un autre serveur.
  if (new URL(url).origin !== new URL(base).origin) {
    throw new GraphError("L'annuaire a renvoyé une adresse inattendue.", "indisponible");
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json", ...headers },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GraphError("L'annuaire Microsoft 365 ne répond pas. Réessayez dans un instant.", "indisponible");
  }
  if (response.status === 401 || response.status === 403) {
    throw new GraphError(`Microsoft a refusé la lecture de l'annuaire. ${CONSENT_HINT}`, "autorisation");
  }
  if (response.status === 404) throw new GraphError("Ce groupe est introuvable dans l'annuaire.", "introuvable");
  if (!response.ok) {
    throw new GraphError(`L'annuaire Microsoft 365 a répondu par une erreur (${response.status}).`, "indisponible");
  }
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") throw new GraphError("Réponse illisible de l'annuaire.", "indisponible");
  return body;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function toGroup(raw: unknown): DirectoryGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const type = typeof r["@odata.type"] === "string" ? r["@odata.type"] : "#microsoft.graph.group";
  const id = text(r.id, 64);
  const name = text(r.displayName, 200);
  if (type !== "#microsoft.graph.group" || !GUID.test(id) || !name) return null;
  return { id: id.toLowerCase(), name, mail: text(r.mail, 254) || null };
}

async function collect(token: string, first: string, limit: number, headers?: Record<string, string>): Promise<{ items: unknown[]; more: boolean }> {
  const items: unknown[] = [];
  let url: string | null = first;
  for (let page = 0; url && page < 20; page++) {
    const body = await get(token, url, headers);
    if (Array.isArray(body.value)) items.push(...body.value);
    url = typeof body["@odata.nextLink"] === "string" ? (body["@odata.nextLink"] as string) : null;
    if (items.length > limit) return { items: items.slice(0, limit), more: true };
  }
  return { items, more: url !== null };
}

/** Groupes dont la personne connectée est membre. */
export async function listMyGroups(token: string): Promise<DirectoryGroup[]> {
  const url = `${graphBaseUrl()}/me/memberOf?$select=id,displayName,mail&$top=100`;
  const { items } = await collect(token, url, GROUPS_MAX);
  return sortGroups(items.map(toGroup).filter((g): g is DirectoryGroup => g !== null));
}

/** Recherche de groupes par début de nom ou d'adresse. */
export async function searchGroups(token: string, query: string): Promise<DirectoryGroup[]> {
  const q = query.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (q.length < 2) return [];
  const search = encodeURIComponent(`"displayName:${q}" OR "mail:${q}"`);
  const url = `${graphBaseUrl()}/groups?$search=${search}&$select=id,displayName,mail&$top=25`;
  const { items } = await collect(token, url, 50, { ConsistencyLevel: "eventual" });
  return sortGroups(items.map(toGroup).filter((g): g is DirectoryGroup => g !== null));
}

function sortGroups(groups: DirectoryGroup[]): DirectoryGroup[] {
  const unique = new Map(groups.map((g) => [g.id, g]));
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export async function getGroup(token: string, groupId: string): Promise<DirectoryGroup> {
  if (!GUID.test(groupId)) throw new GraphError("Ce groupe est introuvable dans l'annuaire.", "introuvable");
  const group = toGroup(await get(token, `${graphBaseUrl()}/groups/${groupId.toLowerCase()}?$select=id,displayName,mail`));
  if (!group) throw new GraphError("Ce groupe est introuvable dans l'annuaire.", "introuvable");
  return group;
}

/**
 * Membres directs d'un groupe qui sont des personnes de l'organisation.
 * L'adresse retenue est l'identifiant de connexion (userPrincipalName) : c'est
 * elle que Microsoft transmet à la connexion et que l'application compare.
 * Les comptes invités d'une autre organisation sont écartés.
 */
export async function listGroupMembers(token: string, groupId: string): Promise<{ entries: ImportEntry[]; skipped: number }> {
  if (!GUID.test(groupId)) throw new GraphError("Ce groupe est introuvable dans l'annuaire.", "introuvable");
  const url = `${graphBaseUrl()}/groups/${groupId.toLowerCase()}/members?$select=id,displayName,userPrincipalName&$top=200`;
  const { items, more } = await collect(token, url, GROUP_MAX_MEMBERS);
  if (more) {
    throw new GraphError(
      `Ce groupe compte plus de ${GROUP_MAX_MEMBERS} membres. Choisissez un groupe plus précis : l'application n'importe pas de population entière ni de liste d'élèves.`,
      "trop_grand",
    );
  }
  const entries: ImportEntry[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const raw of items) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const type = typeof r["@odata.type"] === "string" ? r["@odata.type"] : "#microsoft.graph.user";
    const email = text(r.userPrincipalName, 254).toLowerCase();
    if (type !== "#microsoft.graph.user" || !isEmail(email) || email.includes("#ext#") || seen.has(email)) {
      skipped++;
      continue;
    }
    seen.add(email);
    entries.push({ email, displayName: text(r.displayName, 200) || email });
  }
  entries.sort((a, b) => a.displayName.localeCompare(b.displayName, "fr"));
  return { entries, skipped };
}
