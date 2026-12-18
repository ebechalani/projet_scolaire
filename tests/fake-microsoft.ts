// Microsoft SIMULÉ en local pour les tests : un émetteur OpenID Connect sur le
// modèle de Microsoft Entra ID et un annuaire sur le modèle de Microsoft Graph.
// Aucun test ne contacte Microsoft.

import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";

export const FAKE_CLIENT_ID = "client-de-test";
export const FAKE_CLIENT_SECRET = "secret-de-test";
export const FAKE_GRAPH_TOKEN = "jeton-annuaire-de-test";

export type FakeGroup = { id: string; displayName: string; mail?: string | null };
export type FakeMember = Record<string, unknown>;

export type FakeMicrosoft = {
  base: string;
  /** Revendications du prochain jeton d'identité délivré. */
  identity: { tid: string; oid: string; preferred_username: string; name: string };
  /** Groupes renvoyés par « /me/memberOf » et par la recherche. */
  myGroups: unknown[];
  searchResults: unknown[];
  groups: Map<string, FakeGroup>;
  members: Map<string, FakeMember[]>;
  /** Taille de page de la liste des membres. */
  pageSize: number;
  /** Si défini, toutes les requêtes à l'annuaire répondent par ce code. */
  graphStatus: number | null;
  /** Si défini, adresse de « page suivante » renvoyée telle quelle (serveur étranger). */
  foreignNextLink: string | null;
  /** Requêtes reçues par l'annuaire (chemin + en-têtes utiles). */
  graphCalls: { path: string; authorization: string; consistency: string }[];
  /** Simule le passage par la page de consentement : renvoie l'URL de retour. */
  authorize(authorizationUrl: string): URL;
  close(): Promise<void>;
};

export async function startFakeMicrosoft(): Promise<FakeMicrosoft> {
  const pair = await generateKeyPair("RS256");
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "cle-1", alg: "RS256", use: "sig" };
  const authorizations = new Map<string, { challenge: string; nonce: string }>();
  let base = "";

  const fake: FakeMicrosoft = {
    base: "",
    identity: { tid: "", oid: "", preferred_username: "", name: "" },
    myGroups: [],
    searchResults: [],
    groups: new Map(),
    members: new Map(),
    pageSize: 200,
    graphStatus: null,
    foreignNextLink: null,
    graphCalls: [],
    authorize(authorizationUrl) {
      const authUrl = new URL(authorizationUrl);
      const code = `code-${Math.random().toString(36).slice(2)}`;
      authorizations.set(code, {
        challenge: authUrl.searchParams.get("code_challenge")!,
        nonce: authUrl.searchParams.get("nonce")!,
      });
      const callback = new URL("http://localhost:3000/api/auth/microsoft/callback");
      callback.searchParams.set("code", code);
      callback.searchParams.set("state", authUrl.searchParams.get("state")!);
      return callback;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url!, base);
    const json = (body: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };

    // ── Émetteur OpenID Connect ──────────────────────────────────────────────
    if (url.pathname === "/organizations/v2.0/.well-known/openid-configuration") {
      return json({
        issuer: `${base}/{tenantid}/v2.0`,
        authorization_endpoint: `${base}/organizations/oauth2/v2.0/authorize`,
        token_endpoint: `${base}/organizations/oauth2/v2.0/token`,
        jwks_uri: `${base}/organizations/discovery/v2.0/keys`,
        response_types_supported: ["code"],
        subject_types_supported: ["pairwise"],
        id_token_signing_alg_values_supported: ["RS256"],
      });
    }
    if (url.pathname === "/organizations/discovery/v2.0/keys") return json({ keys: [jwk] });
    // Page de consentement simulée : accord immédiat, retour vers l'application.
    if (url.pathname === "/organizations/oauth2/v2.0/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "http://localhost:3000/");
      back.search = fake.authorize(url.href).search;
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (url.pathname === "/organizations/oauth2/v2.0/token" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      const auth = authorizations.get(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!auth || auth.challenge !== challenge || form.get("client_secret") !== FAKE_CLIENT_SECRET) {
        return json({ error: "invalid_grant" }, 400);
      }
      const idToken = await new SignJWT({ nonce: auth.nonce, ...fake.identity })
        .setProtectedHeader({ alg: "RS256", kid: "cle-1" })
        .setIssuer(`${base}/${fake.identity.tid}/v2.0`)
        .setAudience(FAKE_CLIENT_ID)
        .setSubject("sujet-pairwise")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(pair.privateKey);
      return json({ access_token: FAKE_GRAPH_TOKEN, token_type: "Bearer", expires_in: 300, id_token: idToken });
    }

    // ── Annuaire (modèle Microsoft Graph) ────────────────────────────────────
    if (url.pathname.startsWith("/graph/v1.0/")) {
      fake.graphCalls.push({
        path: url.pathname + url.search,
        authorization: req.headers.authorization ?? "",
        consistency: String(req.headers.consistencylevel ?? ""),
      });
      if (req.headers.authorization !== `Bearer ${FAKE_GRAPH_TOKEN}`) return json({ error: { code: "InvalidAuthenticationToken" } }, 401);
      if (fake.graphStatus) return json({ error: { code: "Erreur simulée" } }, fake.graphStatus);
      const path = url.pathname.slice("/graph/v1.0".length);
      if (path === "/me/memberOf") return json({ value: fake.myGroups });
      if (path === "/groups") {
        if (req.headers.consistencylevel !== "eventual") return json({ error: { code: "Request_UnsupportedQuery" } }, 400);
        return json({ value: fake.searchResults });
      }
      const group = /^\/groups\/([0-9a-f-]{36})$/.exec(path);
      if (group) {
        const found = fake.groups.get(group[1]);
        return found ? json(found) : json({ error: { code: "Request_ResourceNotFound" } }, 404);
      }
      const members = /^\/groups\/([0-9a-f-]{36})\/members$/.exec(path);
      if (members) {
        const all = fake.members.get(members[1]);
        if (!all) return json({ error: { code: "Request_ResourceNotFound" } }, 404);
        const offset = Number(url.searchParams.get("$skiptoken") ?? "0");
        const page = all.slice(offset, offset + fake.pageSize);
        const more = offset + fake.pageSize < all.length;
        const nextLink = fake.foreignNextLink ?? `${base}/graph/v1.0/groups/${members[1]}/members?$skiptoken=${offset + fake.pageSize}`;
        return json({ value: page, ...(more || fake.foreignNextLink ? { "@odata.nextLink": nextLink } : {}) });
      }
      return json({ error: { code: "BadRequest" } }, 400);
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("adresse inattendue");
  base = `http://127.0.0.1:${address.port}`;
  fake.base = base;
  return fake;
}

export function user(displayName: string, userPrincipalName: string): FakeMember {
  return { "@odata.type": "#microsoft.graph.user", id: crypto.randomUUID(), displayName, userPrincipalName };
}
