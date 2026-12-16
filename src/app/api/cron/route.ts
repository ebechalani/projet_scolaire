import { timingSafeEqual } from "node:crypto";
import { cronSecret } from "@/server/env";
import { runScheduledWork } from "@/server/services/emails";

/**
 * Tâche planifiée (contrôle quotidien des retards, envoi des e-mails en attente).
 * Fermée tant que CRON_SECRET n'est pas défini ; n'expose aucune donnée métier.
 */
export async function POST(request: Request): Promise<Response> {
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
