import { randomUUID } from "node:crypto";
import type { VerifiedProfile } from "@/server/auth/identity";
import { buildDemoWorld, type DemoWorld } from "@/server/demo/seed";
import type { DemoIdentity } from "@/server/demo/identities";
import { actorOf } from "@/server/demo/builder";
import type { Actor } from "@/server/actor";
import type { FicheData } from "@/domain/fiche";

/**
 * Monde de test indépendant : mêmes personnages que la démonstration, mais avec
 * des organisations Microsoft et des identifiants uniques à chaque appel.
 */
export async function createWorld(): Promise<DemoWorld & { tag: string }> {
  const tag = randomUUID().slice(0, 8);
  const tenants = new Map<string, string>();
  const map = (identity: DemoIdentity): VerifiedProfile => {
    if (identity.key === "superadmin") return identity;
    if (!tenants.has(identity.msTenantId)) tenants.set(identity.msTenantId, randomUUID());
    return {
      msTenantId: tenants.get(identity.msTenantId)!,
      msObjectId: randomUUID(),
      displayName: identity.displayName,
      email: identity.email.replace("@", `.${tag}@`),
    };
  };
  const world = await buildDemoWorld(map, { schoolSuffix: ` ${tag}` });
  return { ...world, tag };
}

export function person(world: DemoWorld, key: string, school: "a" | "b" = key.startsWith("b-") ? "b" : "a"): Promise<Actor> {
  return actorOf(world.profiles[key], world[school].schoolId);
}

/** La sortie du scénario 3 : « Visite du musée des sciences ». */
export function museumVisit(world: DemoWorld, overrides: Partial<FicheData> = {}): Partial<FicheData> & { title: string } {
  return {
    title: "Visite du musée des sciences",
    actionType: "sortie",
    nature: "pedagogique",
    schoolYearId: world.a.yearId,
    objectifs: "Observer des expériences scientifiques en lien avec le programme de quatrième.",
    classIds: [world.a.classes["4e B"]],
    headcount: 24,
    description: "Visite guidée des expositions permanentes et atelier d'expérimentation.",
    location: "Musée des sciences",
    startDate: "2027-02-09",
    startTime: "08:00",
    endTime: "13:00",
    transport: "Départ en bus",
    meetingPoint: "Devant l'établissement",
    budgetStatus: "chiffre",
    budgetLines: [
      { label: "Transport en bus", amount: 120, currency: "USD", basis: "global", payer: "etablissement" },
      { label: "Billets d'entrée", amount: 10, currency: "USD", basis: "par_eleve", payer: "familles" },
    ],
    notesInternes: "NOTE-INTERNE-CONFIDENTIELLE : prévoir une marge pour le bus.",
    ...overrides,
  };
}

export async function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const actual = (error as { code?: string }).code;
    if (actual !== code) throw new Error(`Erreur « ${code} » attendue, obtenu : ${actual ?? error}`);
    return;
  }
  throw new Error(`Erreur « ${code} » attendue, mais l'opération a réussi.`);
}
