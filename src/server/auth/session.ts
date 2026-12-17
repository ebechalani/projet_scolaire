// Session côté Next.js : cookie opaque, résolu à chaque requête.

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { Actor, Identity } from "../actor";
import { isProduction } from "../env";
import { resolveSession, SESSION_DURATION_HOURS, type SessionInfo } from "./identity";
import { flushSchoolWork } from "../services/emails";

export const SESSION_COOKIE = "ps_session";
export const OIDC_COOKIE = "ps_oidc";

export const getSession = cache(async (): Promise<SessionInfo | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return resolveSession(token);
});

export async function sessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: SESSION_DURATION_HOURS * 3600,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Personne connectée, avec ou sans établissement. */
export async function requireSession(): Promise<SessionInfo> {
  const session = await getSession();
  if (!session) redirect("/");
  return session;
}

/** Personne connectée ET rattachée à un établissement actif. */
export async function requireActor(): Promise<Actor> {
  const session = await requireSession();
  if (!session.actor) redirect("/espaces");
  scheduleSchoolWork(session.actor.schoolId, session.actor.school.timezone);
  return session.actor;
}

/**
 * Une fois la réponse envoyée : contrôle quotidien (retards) et envoi des
 * e-mails en attente de l'établissement. Une seule fois par requête.
 */
const scheduleSchoolWork = cache((schoolId: string, timezone: string): void => {
  try {
    after(() => flushSchoolWork(schoolId, timezone));
  } catch {
    // Hors d'une requête (scripts, tests) : rien à planifier.
  }
});

export async function requirePlatformAdmin(): Promise<Identity> {
  const session = await requireSession();
  if (!session.identity.platformAdmin) redirect("/espaces");
  return session.identity;
}
