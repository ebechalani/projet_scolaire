"use server";

import { redirect } from "next/navigation";
import { selectActiveSchool, signIn, signOut } from "@/server/auth/identity";
import { clearSessionCookie, sessionToken, setSessionCookie } from "@/server/auth/session";
import { DEMO_IDENTITIES } from "@/server/demo/identities";
import { devLoginEnabled } from "@/server/env";
import { safePath } from "@/server/action";

export async function logoutAction(): Promise<void> {
  const token = await sessionToken();
  if (token) await signOut(token);
  await clearSessionCookie();
  redirect("/");
}

export async function chooseSchoolAction(formData: FormData): Promise<void> {
  const token = await sessionToken();
  const schoolId = String(formData.get("schoolId") ?? "");
  if (!token) redirect("/");
  const ok = await selectActiveSchool(token, schoolId);
  redirect(ok ? "/accueil" : "/espaces");
}

/**
 * Connexion avec une identité FICTIVE. Disponible uniquement en test local :
 * `devLoginEnabled()` est toujours faux quand NODE_ENV vaut « production ».
 */
export async function devLoginAction(formData: FormData): Promise<void> {
  if (!devLoginEnabled()) redirect("/");
  const key = String(formData.get("key") ?? "");
  const identity = DEMO_IDENTITIES.find((i) => i.key === key);
  if (!identity) redirect("/");
  const { token } = await signIn({
    msTenantId: identity.msTenantId,
    msObjectId: identity.msObjectId,
    email: identity.email,
    displayName: identity.displayName,
  });
  await setSessionCookie(token);
  const next = String(formData.get("suite") ?? "");
  // Un seul établissement : entrée directe. Sinon l'accueil renvoie vers « Mon accès ».
  redirect(safePath(next, "/accueil"));
}
