import { hasRole, type Actor } from "./actor";
import { requireActor } from "./auth/session";
import { notFound } from "next/navigation";

/** Pages de paramétrage : administrateur local uniquement (le layout affiche déjà le refus). */
export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (!hasRole(actor, "admin")) notFound();
  return actor;
}
