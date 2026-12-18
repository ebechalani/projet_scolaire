"use server";

import { hasRole } from "@/server/actor";
import { testAiConnection, type AiTestResult } from "@/server/ai";
import { requireActor } from "@/server/auth/session";

/** « Tester la connexion » : réservé à l'administrateur local ; aucune donnée de l'établissement n'est transmise. */
export async function testAiConnectionAction(): Promise<AiTestResult> {
  const actor = await requireActor();
  if (!hasRole(actor, "admin")) return { ok: false, message: "Cet essai est réservé à l'administrateur local." };
  return testAiConnection();
}
