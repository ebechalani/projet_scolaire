// Vocabulaire commun à toute l'application (valeurs stockées ↔ libellés affichés).

export const ROLES = [
  "admin",
  "enseignant",
  "direction_cycle",
  "finance",
  "chef_etablissement",
  "vie_scolaire",
  "communication",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur local",
  enseignant: "Enseignant",
  direction_cycle: "Direction du cycle",
  finance: "Service financier",
  chef_etablissement: "Chef d'établissement",
  vie_scolaire: "Vie scolaire",
  communication: "Service communication",
};

/** Rôles pouvant porter un visa dans un circuit de validation. */
export const VISA_ROLES = ["direction_cycle", "finance", "chef_etablissement"] as const;
export type VisaRole = (typeof VISA_ROLES)[number];

export const ACTION_TYPES = ["intervention", "evenement", "sortie", "voyage"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_TYPE_LABELS: Record<ActionType, string> = {
  intervention: "Intervention en classe",
  evenement: "Action ou événement",
  sortie: "Sortie",
  voyage: "Voyage scolaire",
};

export const NATURES = ["pedagogique", "culturelle", "citoyenne", "autre"] as const;
export type Nature = (typeof NATURES)[number];
export const NATURE_LABELS: Record<Nature, string> = {
  pedagogique: "Pédagogique",
  culturelle: "Culturelle",
  citoyenne: "Citoyenne",
  autre: "Autre",
};

export const PROJECT_STATUSES = [
  "brouillon",
  "deposee",
  "a_completer",
  "en_revision",
  "validee",
  "refusee",
  "realisee",
  "annulee",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  brouillon: "Brouillon",
  deposee: "Déposée",
  a_completer: "À compléter",
  en_revision: "Révision en cours",
  validee: "Validée",
  refusee: "Refusée",
  realisee: "Réalisée",
  annulee: "Annulée",
};

export const STEP_STATUSES = ["a_venir", "recue", "en_examen", "validee", "complements", "refusee"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const STEP_STATUS_LABELS: Record<StepStatus, string> = {
  a_venir: "À venir",
  recue: "Reçue, non ouverte",
  en_examen: "En cours d'examen",
  validee: "Visa accordé",
  complements: "Compléments demandés",
  refusee: "Refusée",
};

export const BUDGET_STATUSES = ["non_renseigne", "gratuit", "chiffre", "inconnu"] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];
export const BUDGET_STATUS_LABELS: Record<BudgetStatus, string> = {
  non_renseigne: "Non renseigné",
  gratuit: "Action gratuite",
  chiffre: "Budget chiffré",
  inconnu: "Montant pas encore connu",
};

export const FORMATIONS = ["aucune", "a_prevoir", "suivie"] as const;
export type Formation = (typeof FORMATIONS)[number];
export const FORMATION_LABELS: Record<Formation, string> = {
  aucune: "Aucune",
  a_prevoir: "À prévoir",
  suivie: "Suivie",
};

export const REF_KINDS = ["discipline", "axe", "parcours", "salle"] as const;
export type RefKind = (typeof REF_KINDS)[number];
export const REF_KIND_LABELS: Record<RefKind, { singular: string; plural: string }> = {
  discipline: { singular: "Discipline", plural: "Disciplines" },
  axe: { singular: "Axe du projet d'établissement", plural: "Axes du projet d'établissement" },
  parcours: { singular: "Parcours éducatif", plural: "Parcours éducatifs" },
  salle: { singular: "Salle réservable", plural: "Salles réservables" },
};

/** Objectifs de développement durable (liste officielle des Nations unies). */
export const ODD: { n: number; label: string }[] = [
  { n: 1, label: "Pas de pauvreté" },
  { n: 2, label: "Faim « zéro »" },
  { n: 3, label: "Bonne santé et bien-être" },
  { n: 4, label: "Éducation de qualité" },
  { n: 5, label: "Égalité entre les sexes" },
  { n: 6, label: "Eau propre et assainissement" },
  { n: 7, label: "Énergie propre et d'un coût abordable" },
  { n: 8, label: "Travail décent et croissance économique" },
  { n: 9, label: "Industrie, innovation et infrastructure" },
  { n: 10, label: "Inégalités réduites" },
  { n: 11, label: "Villes et communautés durables" },
  { n: 12, label: "Consommation et production responsables" },
  { n: 13, label: "Lutte contre les changements climatiques" },
  { n: 14, label: "Vie aquatique" },
  { n: 15, label: "Vie terrestre" },
  { n: 16, label: "Paix, justice et institutions efficaces" },
  { n: 17, label: "Partenariats pour la réalisation des objectifs" },
];

export const DOCUMENT_KINDS = ["circulaire", "message_familles", "note_personnel", "programme"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  circulaire: "Circulaire aux parents",
  message_familles: "Message court aux familles",
  note_personnel: "Note au personnel",
  programme: "Programme",
};

export const TIMEZONES = [
  "Asia/Beirut",
  "Europe/Paris",
  "Africa/Casablanca",
  "Africa/Tunis",
  "Africa/Cairo",
  "Africa/Dakar",
  "Africa/Abidjan",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Europe/London",
  "Europe/Brussels",
  "Europe/Zurich",
  "America/Montreal",
  "America/New_York",
  "Indian/Reunion",
  "UTC",
] as const;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
