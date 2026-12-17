import { timingSafeEqual } from "node:crypto";
import { cronSecret } from "@/server/env";
import { runScheduledWork } from "@/server/services/emails";

/**
 * Tâche planifiée (contrôle quotidien des retards, envoi des e-mails en attente).
 * Fermée tant que CRON_SECRET n'est pas défini ; n'expose aucune donnée métier.
 *
 * Le jeton n'est accepté que dans l'en-tête « Authorization », jamais dans
 * l'adresse. GET est accepté parce que le planificateur de Vercel appelle la
 * route ainsi ; POST reste disponible pour tout autre planificateur.
 */
async function run(request: Request): Promise<Response> {
  const secret = cronSecret();
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret ?? ""}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (!secret || secret.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) {
    return new Response(null, { status: 404 });
  }
  const result = await runScheduledWork();
  return Response.json({ etablissements: result.schools, envoyes: result.sent, echecs: result.failed });
}

export const GET = run;
export const POST = run;
