import { NextResponse, type NextRequest } from "next/server";
import { hasRole } from "@/server/actor";
import { beginDirectoryAccess, MicrosoftLoginError } from "@/server/auth/microsoft";
import { getSession, OIDC_COOKIE } from "@/server/auth/session";
import { appUrl, isProduction } from "@/server/env";

const MEMBERS = "/parametres/membres";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Départ d'une lecture de l'annuaire Microsoft 365 pour l'import de membres.
 * Réservé à l'administrateur local connecté. Aucune donnée n'est lue ici : la
 * personne est renvoyée vers Microsoft, qui lui demande son accord.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(`${appUrl()}/`);
  if (!session.actor || !hasRole(session.actor, "admin")) return new NextResponse(null, { status: 404 });

  const groupId = request.nextUrl.searchParams.get("groupe") ?? "";
  const query = (request.nextUrl.searchParams.get("recherche") ?? "").trim();
  try {
    const { url, pending } = await beginDirectoryAccess({
      loginHint: session.identity.email,
      next: MEMBERS,
      ...(GUID.test(groupId) ? { groupId } : query ? { query } : {}),
    });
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
    const message = error instanceof MicrosoftLoginError ? error.message : "Impossible de joindre le service Microsoft.";
    if (!(error instanceof MicrosoftLoginError)) console.error("[annuaire]", error instanceof Error ? error.message : "erreur inconnue");
    return NextResponse.redirect(`${appUrl()}${MEMBERS}?erreur=${encodeURIComponent(message)}`);
  }
}
