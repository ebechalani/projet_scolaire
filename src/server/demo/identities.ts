// Identités FICTIVES pour l'environnement de test local uniquement.
// Elles imitent ce que Microsoft Entra ID transmet (organisation + identifiant
// stable) mais ne correspondent à aucune organisation réelle.

import type { VerifiedProfile } from "../auth/identity";

export const DEMO_TENANTS = {
  plateforme: "00000000-0000-4000-8000-00000000aaaa",
  ecoleA: "00000000-0000-4000-8000-00000000a001",
  ecoleB: "00000000-0000-4000-8000-00000000b001",
  ecoleC: "00000000-0000-4000-8000-00000000c001",
} as const;

export type DemoIdentity = VerifiedProfile & { key: string; group: string; description: string };

function identity(
  key: string,
  group: string,
  tenant: string,
  n: number,
  displayName: string,
  email: string,
  description: string,
): DemoIdentity {
  return {
    key,
    group,
    description,
    msTenantId: tenant,
    msObjectId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    displayName,
    email,
  };
}

const A = DEMO_TENANTS.ecoleA;
const B = DEMO_TENANTS.ecoleB;

export const DEMO_IDENTITIES: DemoIdentity[] = [
  identity("superadmin", "Plateforme", DEMO_TENANTS.plateforme, 1, "Camille Durand", "camille.durand@plateforme.example", "Super-administratrice de la plateforme"),

  identity("a-admin", "École A — Lycée des Cèdres", A, 101, "Nadine Khoury", "nadine.khoury@cedres.example", "Administratrice locale"),
  identity("a-enseignant", "École A — Lycée des Cèdres", A, 102, "Karim Haddad", "karim.haddad@cedres.example", "Enseignant (SVT)"),
  identity("a-enseignante2", "École A — Lycée des Cèdres", A, 103, "Léa Martin", "lea.martin@cedres.example", "Enseignante (histoire-géographie)"),
  identity("a-direction", "École A — Lycée des Cèdres", A, 104, "Rima Saad", "rima.saad@cedres.example", "Proviseure déléguée — direction du collège et du lycée"),
  identity("a-direction-primaire", "École A — Lycée des Cèdres", A, 105, "Maya Aoun", "maya.aoun@cedres.example", "Directrice du primaire"),
  identity("a-finance", "École A — Lycée des Cèdres", A, 106, "Georges Nassar", "georges.nassar@cedres.example", "Service financier"),
  identity("a-chef", "École A — Lycée des Cèdres", A, 107, "Hala Farah", "hala.farah@cedres.example", "Cheffe d'établissement"),
  identity("a-adjoint", "École A — Lycée des Cèdres", A, 111, "Fadi Sleiman", "fadi.sleiman@cedres.example", "Proviseur adjoint"),
  identity("a-vie-scolaire", "École A — Lycée des Cèdres", A, 108, "Sami Rahme", "sami.rahme@cedres.example", "CPE — vie scolaire"),
  identity("a-communication", "École A — Lycée des Cèdres", A, 110, "Jad Tabet", "jad.tabet@cedres.example", "Chargé de communication"),
  identity("a-sans-acces", "École A — Lycée des Cèdres", A, 109, "Paul Visiteur", "paul.visiteur@cedres.example", "Compte Microsoft de la même organisation, sans autorisation locale"),

  identity("b-admin", "École B — Collège Les Oliviers", B, 201, "Omar Fayad", "omar.fayad@oliviers.example", "Administrateur local et chef d'établissement"),
  identity("b-enseignante", "École B — Collège Les Oliviers", B, 202, "Sarah Mansour", "sarah.mansour@oliviers.example", "Enseignante"),
  identity("b-direction", "École B — Collège Les Oliviers", B, 203, "Yara Karam", "yara.karam@oliviers.example", "Direction du cycle"),

  identity("c-demandeur", "Nouvel établissement", DEMO_TENANTS.ecoleC, 301, "Tarek Salameh", "tarek.salameh@littoral.example", "Demandeur — École du Littoral (inscription à faire ou en attente)"),
];

export function demoIdentity(key: string): DemoIdentity {
  const found = DEMO_IDENTITIES.find((i) => i.key === key);
  if (!found) throw new Error(`Identité de démonstration inconnue : ${key}`);
  return found;
}

/** Valeur de PLATFORM_ADMINS correspondant à la super-administratrice fictive. */
export const DEMO_PLATFORM_ADMIN = `${DEMO_TENANTS.plateforme}:00000000-0000-4000-8000-000000000001`;
