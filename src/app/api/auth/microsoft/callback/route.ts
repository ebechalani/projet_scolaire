import { NextResponse, type NextRequest } from "next/server";
import { asActor, hasRole } from "@/server/actor";
import { signIn } from "@/server/auth/identity";
import { completeDirectoryAccess, completeLogin, MicrosoftLoginError, type PendingLogin } from "@/server/auth/microsoft";
import { getSession, OIDC_COOKIE, SESSION_COOKIE } from "@/server/auth/session";
import { SESSION_DURATION_HOURS } from "@/server/auth/identity";
import { appUrl, isProduction } from "@/server/env";
import { AppError } from "@/server/errors";
import { getGroup, GraphError, listGroupMembers, listMyGroups, searchGroups } from "@/server/microsoft/graph";
import { createGroupChoiceImport, createGroupMembersImport, schoolTenant } from "@/server/services/member-imports";

const MEMBERS = "/parametres/membres";

function fail(message: string, path = "/") {
  const separator = path.includes("?") ? "&" : "?";
  const response = NextResponse.redirect(`${appUrl()}${path}${separator}erreur=${encodeURIComponent(message)}`);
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
  // L'URL de retour est reconstruite à partir de l'adresse publique configurée.
  const callbackUrl = new URL(`${appUrl()}/api/auth/microsoft/callback${request.nextUrl.search}`);
  if (pending.directory) return directory(callbackUrl, pending);
  try {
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

/**
 * Retour d'une lecture de l'annuaire (import de membres). Ce passage n'ouvre ni
 * ne modifie aucune session : il exige une session d'administrateur local déjà
 * ouverte, vérifie que Microsoft a bien authentifié la MÊME personne dans
 * l'organisation de l'établissement, lit l'annuaire, puis n'enregistre qu'une
 * proposition temporaire. Le jeton Microsoft n'est ni conservé ni journalisé.
 */
async function directory(callbackUrl: URL, pending: PendingLogin): Promise<NextResponse> {
  const session = await getSession();
  const actor = session?.actor;
  if (!session || !actor || !hasRole(actor, "admin")) {
    return fail("Votre session a expiré. Reconnectez-vous, puis recommencez l'import.");
  }
  try {
    const { profile, accessToken } = await completeDirectoryAccess(callbackUrl, pending);
    if (profile.msObjectId !== session.identity.msObjectId.toLowerCase() || profile.msTenantId !== session.identity.msTenantId.toLowerCase()) {
      return fail("Le compte Microsoft utilisé n'est pas celui avec lequel vous êtes connecté. Recommencez avec votre propre compte.", MEMBERS);
    }
    const tenant = await asActor(actor, (db) => schoolTenant(db, actor));
    if (tenant !== profile.msTenantId) {
      return fail("Ce compte Microsoft n'appartient pas à l'organisation de cet établissement : son annuaire ne peut pas être lu ici.", MEMBERS);
    }

    const wanted = pending.directory ?? {};
    let importId: string;
    if (wanted.groupId) {
      const group = await getGroup(accessToken, wanted.groupId);
      const members = await listGroupMembers(accessToken, group.id);
      importId = await asActor(actor, (db) => createGroupMembersImport(db, actor, group, members));
    } else {
      const groups = wanted.query ? await searchGroups(accessToken, wanted.query) : await listMyGroups(accessToken);
      const label = wanted.query ? `Groupes Microsoft 365 correspondant à « ${wanted.query} »` : "Vos groupes Microsoft 365";
      importId = await asActor(actor, (db) => createGroupChoiceImport(db, actor, label, groups));
    }
    const response = NextResponse.redirect(`${appUrl()}${MEMBERS}/import/${importId}`);
    response.cookies.delete({ name: OIDC_COOKIE, path: "/api/auth/microsoft" });
    return response;
  } catch (error) {
    if (error instanceof MicrosoftLoginError || error instanceof GraphError || error instanceof AppError) {
      return fail(error.message, MEMBERS);
    }
    console.error("[annuaire]", error instanceof Error ? error.message : "erreur inconnue");
    return fail("La lecture de l'annuaire a échoué. Veuillez réessayer.", MEMBERS);
  }
}
