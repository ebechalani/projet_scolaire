import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { getLogo, parseLogoSlot } from "@/server/services/referentials";

/**
 * Logo de l'établissement actif, ou l'un de ses logos d'en-tête avec
 * « ?emplacement=partenaire » ou « ?emplacement=troisieme » : jamais servi
 * sans session valide.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await getSession();
  const actor = session?.actor;
  if (!actor) return new Response(null, { status: 404 });
  const slot = parseLogoSlot(new URL(request.url).searchParams.get("emplacement"));
  const logo = await asActor(actor, (db) => getLogo(db, actor, slot));
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: { "Content-Type": logo.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
