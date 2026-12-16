import type { DbContext } from "./db";
import { withDb, type Db } from "./db";
import { refuse } from "./errors";
import type { Role } from "@/domain/referentiel";

/** Identité vérifiée (Microsoft) d'une personne connectée, hors de tout établissement. */
export type Identity = {
  userId: string;
  email: string;
  displayName: string;
  msTenantId: string;
  msObjectId: string;
  platformAdmin: boolean;
};

export type SchoolInfo = {
  id: string;
  name: string;
  timezone: string;
  brandColor: string;
  reminderDelayDays: number;
  hasLogo: boolean;
};

/** Personne agissant dans un établissement précis, avec ses rôles locaux. */
export type Actor = {
  userId: string;
  memberId: string;
  schoolId: string;
  displayName: string;
  email: string;
  roles: Role[];
  /** Cycles suivis pour la direction de cycle (vide = tous). */
  cycleIds: string[];
  school: SchoolInfo;
};

export function schoolContext(actor: Actor): DbContext {
  return { userId: actor.userId, schoolId: actor.schoolId };
}

export function platformContext(identity: Identity): DbContext {
  if (!identity.platformAdmin) throw refuse("Cette page est réservée aux super-administrateurs de la plateforme.");
  return { userId: identity.userId, platformAdmin: true };
}

export function userContext(identity: Identity): DbContext {
  return { userId: identity.userId };
}

export function asActor<T>(actor: Actor, fn: (db: Db) => Promise<T>): Promise<T> {
  return withDb(schoolContext(actor), fn);
}

export function hasRole(actor: Actor, ...roles: Role[]): boolean {
  return roles.some((r) => actor.roles.includes(r));
}

export function requireRole(actor: Actor, ...roles: Role[]): void {
  if (!hasRole(actor, ...roles)) throw refuse();
}
