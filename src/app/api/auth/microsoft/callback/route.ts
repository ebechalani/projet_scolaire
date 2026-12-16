import { NextResponse, type NextRequest } from "next/server";
import { signIn } from "@/server/auth/identity";
import { completeLogin, MicrosoftLoginError, type PendingLogin } from "@/server/auth/microsoft";
import { OIDC_COOKIE, SESSION_COOKIE } from "@/server/auth/session";
import { SESSION_DURATION_HOURS } from "@/server/auth/identity";
import { appUrl, isProduction } from "@/server/env";

function fail(message: string) {
  const response = NextResponse.redirect(`${appUrl()}/?erreur=${encodeURIComponent(message)}`);
  response.cookies.delete({ name: OIDC_COOKIE, path: "/api/auth/microsoft" });
  return response;
}

export async function GET(request: NextRequest) {
  const raw = request.cookies.get(OIDC_COOKIE)?.value;
  if (!raw) return fail("La tentative de connexion a expiré. Veuillez recommencer.");
  let pending: PendingLogin;
  try {
    pending = JSON.parse(raw) as PendingLogin;
  } catch {
    return fail("La tentative de connexion est invalide. Veuillez recommencer.");
  }
  try {
    // L'URL de retour est reconstruite à partir de l'adresse publique configurée.
    const callbackUrl = new URL(`${appUrl()}/api/auth/microsoft/callback${request.nextUrl.search}`);
    const profile = await completeLogin(callbackUrl, pending);
    const { token } = await signIn(profile);
    const response = NextResponse.redirect(`${appUrl()}${pending.next}`);
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction(),
      path: "/",
      maxAge: SESSION_DURATION_HOURS * 3600,
    });
    response.cookies.delete({ name: OIDC_COOKIE, path: "/api/auth/microsoft" });
    return response;
  } catch (error) {
    if (error instanceof MicrosoftLoginError) return fail(error.message);
    console.error("[connexion]", error);
    return fail("La connexion a échoué. Veuillez réessayer.");
  }
}
