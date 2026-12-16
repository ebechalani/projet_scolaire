import { NextResponse, type NextRequest } from "next/server";
import { beginLogin, MicrosoftLoginError } from "@/server/auth/microsoft";
import { OIDC_COOKIE } from "@/server/auth/session";
import { appUrl, isProduction } from "@/server/env";

export async function GET(request: NextRequest) {
  try {
    const { url, pending } = await beginLogin(request.nextUrl.searchParams.get("suite"));
    const response = NextResponse.redirect(url);
    response.cookies.set(OIDC_COOKIE, JSON.stringify(pending), {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction(),
      path: "/api/auth/microsoft",
      maxAge: 600,
    });
    return response;
  } catch (error) {
    const message =
      error instanceof MicrosoftLoginError ? error.message : "Impossible de joindre le service de connexion Microsoft.";
    if (!(error instanceof MicrosoftLoginError)) console.error("[connexion]", error);
    return NextResponse.redirect(`${appUrl()}/?erreur=${encodeURIComponent(message)}`);
  }
}
