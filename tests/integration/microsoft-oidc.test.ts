// Vérifie le flux OpenID Connect contre un émetteur SIMULÉ en local, construit
// sur le modèle de Microsoft Entra ID (émetteur par organisation, « tid »,
// « oid »). Ce test ne contacte jamais Microsoft.

import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { beginLogin, completeLogin, resetDiscoveryCache } from "@/server/auth/microsoft";

const TENANT = "11111111-2222-4333-8444-555555555555";
const OBJECT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CLIENT_ID = "client-de-test";

let server: Server;
let base: string;
let privateKey: CryptoKey;
let rogueKey: CryptoKey;
let jwk: JWK;
/** Paramètres de la prochaine réponse du point de jetons. */
let next: { claims: Record<string, unknown>; issuerTenant: string; key?: CryptoKey; nonce?: string };
const authorizations = new Map<string, { challenge: string; nonce: string }>();

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey as CryptoKey;
  rogueKey = (await generateKeyPair("RS256")).privateKey as CryptoKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "cle-1", alg: "RS256", use: "sig" };

  server = createServer(async (req, res) => {
    const url = new URL(req.url!, base);
    const json = (body: unknown) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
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
    if (url.pathname === "/organizations/oauth2/v2.0/token" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      const auth = authorizations.get(form.get("code") ?? "");
      const verifier = form.get("code_verifier") ?? "";
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      if (!auth || auth.challenge !== challenge || form.get("client_secret") !== "secret-de-test") {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "invalid_grant" }));
      }
      const idToken = await new SignJWT({ nonce: next.nonce ?? auth.nonce, ...next.claims })
        .setProtectedHeader({ alg: "RS256", kid: "cle-1" })
        .setIssuer(`${base}/${next.issuerTenant}/v2.0`)
        .setAudience(CLIENT_ID)
        .setSubject("sujet-pairwise")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(next.key ?? privateKey);
      return json({ access_token: "jeton-opaque", token_type: "Bearer", expires_in: 300, id_token: idToken });
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("adresse inattendue");
  base = `http://127.0.0.1:${address.port}`;

  process.env.MICROSOFT_CLIENT_ID = CLIENT_ID;
  process.env.MICROSOFT_CLIENT_SECRET = "secret-de-test";
  process.env.MICROSOFT_AUTHORITY = `${base}/organizations/v2.0`;
  process.env.APP_URL = "http://localhost:3000";
  resetDiscoveryCache();
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  delete process.env.MICROSOFT_CLIENT_ID;
  delete process.env.MICROSOFT_CLIENT_SECRET;
  delete process.env.MICROSOFT_AUTHORITY;
});

/** Simule le passage par la page de connexion : renvoie l'URL de retour. */
async function authorize(overrides: { state?: string } = {}) {
  const { url, pending } = await beginLogin("/accueil");
  const authUrl = new URL(url);
  const code = `code-${Math.random().toString(36).slice(2)}`;
  authorizations.set(code, {
    challenge: authUrl.searchParams.get("code_challenge")!,
    nonce: authUrl.searchParams.get("nonce")!,
  });
  const callback = new URL("http://localhost:3000/api/auth/microsoft/callback");
  callback.searchParams.set("code", code);
  callback.searchParams.set("state", overrides.state ?? authUrl.searchParams.get("state")!);
  return { authUrl, pending, callback };
}

const goodClaims = { tid: TENANT, oid: OBJECT, preferred_username: "Prenom.Nom@Ecole.example", name: "Prénom Nom" };

describe("connexion OpenID Connect (émetteur simulé)", () => {
  it("demande uniquement « openid profile email », avec PKCE, état et nonce", async () => {
    const { authUrl, pending } = await authorize();
    expect(authUrl.searchParams.get("scope")).toBe("openid profile email");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/microsoft/callback");
    expect(authUrl.searchParams.get("state")).toBe(pending.state);
    expect(pending.next).toBe("/accueil");
  });

  it("accepte un jeton valide et en extrait les identifiants stables", async () => {
    const { pending, callback } = await authorize();
    next = { claims: goodClaims, issuerTenant: TENANT };
    const profile = await completeLogin(callback, pending);
    expect(profile).toEqual({
      msTenantId: TENANT, msObjectId: OBJECT, email: "prenom.nom@ecole.example", displayName: "Prénom Nom",
    });
  });

  it("rejette un état qui ne correspond pas (protection CSRF)", async () => {
    const { pending, callback } = await authorize({ state: "etat-forge" });
    next = { claims: goodClaims, issuerTenant: TENANT };
    await expect(completeLogin(callback, pending)).rejects.toThrow(/vérification de l'identité/);
  });

  it("rejette un jeton dont l'émetteur ne correspond pas à l'organisation annoncée", async () => {
    const { pending, callback } = await authorize();
    next = { claims: goodClaims, issuerTenant: "99999999-9999-4999-8999-999999999999" };
    await expect(completeLogin(callback, pending)).rejects.toThrow(/vérification de l'identité/);
  });

  it("rejette un jeton signé par une autre clé", async () => {
    const { pending, callback } = await authorize();
    next = { claims: goodClaims, issuerTenant: TENANT, key: rogueKey };
    await expect(completeLogin(callback, pending)).rejects.toThrow(/vérification de l'identité/);
  });

  it("rejette un nonce rejoué", async () => {
    const { pending, callback } = await authorize();
    next = { claims: goodClaims, issuerTenant: TENANT, nonce: "autre-nonce" };
    await expect(completeLogin(callback, pending)).rejects.toThrow(/vérification de l'identité/);
  });

  it("refuse les comptes Microsoft personnels et les jetons sans identifiant de personne", async () => {
    const consumer = "9188040d-6c67-4c5b-b112-36a304b66dad";
    let flow = await authorize();
    next = { claims: { ...goodClaims, tid: consumer }, issuerTenant: consumer };
    await expect(completeLogin(flow.callback, flow.pending)).rejects.toThrow(/comptes Microsoft personnels/);
    flow = await authorize();
    next = { claims: { tid: TENANT, preferred_username: "a@b.example" }, issuerTenant: TENANT };
    await expect(completeLogin(flow.callback, flow.pending)).rejects.toThrow(/identifiants d'organisation/);
  });

  it("n'accepte que des chemins internes comme page de retour", async () => {
    expect((await beginLogin("https://exemple.malveillant")).pending.next).toBe("/espaces");
    expect((await beginLogin("//exemple.malveillant")).pending.next).toBe("/espaces");
    expect((await beginLogin("/fiches")).pending.next).toBe("/fiches");
  });
});
