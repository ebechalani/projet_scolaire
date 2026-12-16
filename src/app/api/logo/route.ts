import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { getLogo } from "@/server/services/referentials";

/** Logo de l'établissement actif : jamais servi sans session valide. */
export async function GET(): Promise<Response> {
  const session = await getSession();
  const actor = session?.actor;
  if (!actor) return new Response(null, { status: 404 });
  const logo = await asActor(actor, (db) => getLogo(db, actor));
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: { "Content-Type": logo.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
