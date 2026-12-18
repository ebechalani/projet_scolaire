// Tâches : propositions sans IA (règles locales), échéances, progression.

import { addDays, isIsoDate } from "./dates";
import type { FicheData } from "./fiche";
import { COMMUNICATION_NEED_LABELS, ROLES, type ActionType, type CommunicationNeed, type Role, type TaskStatus } from "./referentiel";

/**
 * Proposition de tâche. Ce n'est PAS une tâche : rien n'est enregistré et
 * personne n'est sollicité tant qu'un membre de l'équipe ne l'a pas acceptée.
 */
export type TaskProposal = {
  title: string;
  description: string;
  /** Échéance proposée (AAAA-MM-JJ) ou null si elle ne peut pas être calculée. */
  dueDate: string | null;
  /** Rôle suggéré pour le responsable : la personne reste à choisir. */
  role: Role | null;
};

export type TaskTemplate = {
  actionType: ActionType | null;
  title: string;
  description: string;
  daysBefore: number | null;
  role: Role | null;
};

const COMMUNICATION_NEED_KEYS = Object.keys(COMMUNICATION_NEED_LABELS) as CommunicationNeed[];

/** Échéance calculée à partir de la date de l'action : jamais inventée. */
export function dueDateFrom(reference: string | null, daysBefore: number | null): string | null {
  if (!reference || !isIsoDate(reference) || daysBefore === null) return null;
  return addDays(reference, -daysBefore);
}

const filled = (value: string | null | undefined) => !!value && value.trim() !== "";

/** Une tâche par besoin de communication coché dans la fiche. */
const COMMUNICATION_TASKS: Record<CommunicationNeed, { title: string; description: string; daysBefore: number; role: Role | null }> = {
  affiche: { title: "Faire réaliser l'affiche", description: "Transmettre au service communication le titre, la date, le lieu et le public.", daysBefore: 14, role: "communication" },
  photos: { title: "Prévoir les photos le jour de l'action", description: "Convenir du créneau avec le service communication et vérifier les autorisations de diffusion.", daysBefore: 5, role: "communication" },
  video: { title: "Prévoir la captation vidéo", description: "Convenir du créneau et du lieu avec le service communication ; vérifier les autorisations de diffusion.", daysBefore: 7, role: "communication" },
  circulaire_familles: { title: "Préparer la circulaire d'information aux familles", description: "La rédiger dans l'onglet « Documents », puis la faire relire avant diffusion.", daysBefore: 14, role: null },
  note_interne: { title: "Préparer la note d'information interne", description: "La rédiger dans l'onglet « Documents », puis la faire relire avant diffusion aux équipes.", daysBefore: 7, role: null },
  site_reseaux: { title: "Préparer la publication (site, réseaux sociaux)", description: "Transmettre un court texte et les photos retenues au service communication.", daysBefore: -3, role: "communication" },
};

/**
 * Propositions déterministes tirées de la fiche. Utilisées quand aucun
 * fournisseur d'IA n'est configuré, ou en repli si le service ne répond pas.
 */
export function proposeTasksLocally(f: FicheData): TaskProposal[] {
  const start = f.startDate;
  const type = f.actionType;
  const proposals: TaskProposal[] = [];
  const add = (title: string, description: string, daysBefore: number | null, role: Role | null = null, reference = start) =>
    proposals.push({ title, description, dueDate: dueDateFrom(reference, daysBefore), role });

  if (f.datePending) {
    add(
      "Fixer la date de l'action",
      `${filled(f.datePendingNote) ? `Période envisagée : ${f.datePendingNote.trim()}. ` : ""}Une fois la date arrêtée avec la vie scolaire, ouvrir une révision de la fiche pour la saisir.`,
      null,
      "vie_scolaire",
    );
  }

  if (type === "voyage" && f.reunionParents === "oui") {
    const meeting = f.reunionDate;
    add("Réserver la salle pour la réunion des parents", "Réserver la salle et le matériel de projection.", meeting ? 14 : 45, null, meeting ?? start);
    add("Préparer le support de la réunion des parents", "Présenter le programme, l'hébergement, les transports et les documents attendus.", meeting ? 7 : 40, null, meeting ?? start);
    add("Vérifier le programme", "Relire le programme jour par jour avant de le présenter aux familles.", meeting ? 7 : 40, null, meeting ?? start);
  }
  if (type === "sortie" || type === "voyage") {
    add("Diffuser la circulaire et recueillir les autorisations", "Remettre la circulaire aux familles et suivre le retour des coupons.", 14);
    add("Confirmer la réservation du transport", filled(f.transport) ? `Transport prévu : ${f.transport.trim()}` : "Transport à préciser dans la fiche.", 7);
    add("Vérifier le retour des autorisations parentales", "Relancer les familles si nécessaire.", 3);
  }
  if (type === "voyage") {
    add("Confirmer l'hébergement", filled(f.hebergement) ? `Hébergement prévu : ${f.hebergement.trim()}` : "Hébergement à préciser dans la fiche.", 21);
    if (filled(f.documentsAttendus)) add("Rassembler les documents attendus", f.documentsAttendus.trim(), 14);
  }
  if (type === "evenement") {
    add("Répartir les rôles au sein de l'équipe", filled(f.equipe) ? f.equipe.trim() : "", 10);
    if (filled(f.reservations)) add("Confirmer les réservations", f.reservations.trim(), 7);
  }
  if (type === "intervention") {
    if (filled(f.intervenants)) add("Confirmer la venue de l'intervenant", f.intervenants.trim(), 5);
    if (f.roomId) add("Vérifier la réservation de la salle", "", 5);
  }
  if (filled(f.materiel) || filled(f.informatique)) {
    add("Préparer le matériel", [f.materiel.trim(), f.informatique.trim()].filter(Boolean).join("\n"), 3);
  }
  if (f.perturbations.length > 0 || filled(f.coursPerturbes)) {
    add("Faire le point avec la vie scolaire sur les cours perturbés", "Vérifier les créneaux concernés et les besoins de remplacement.", 7, "vie_scolaire");
  }
  if (filled(f.locaux)) add("Réserver et préparer les locaux", f.locaux.trim(), 7);
  const needs = COMMUNICATION_NEED_KEYS.filter((need) => f.communicationNeeds.includes(need));
  for (const need of needs) {
    // La circulaire des sorties et voyages est déjà couverte par la tâche de diffusion ci-dessus.
    if (need === "circulaire_familles" && (type === "sortie" || type === "voyage")) continue;
    const task = COMMUNICATION_TASKS[need];
    const details = need === "note_interne" && filled(f.infoInterne) ? `${task.description}
Éléments à y faire figurer : ${f.infoInterne.trim()}` : task.description;
    add(task.title, details, task.daysBefore, task.role);
  }
  if (!needs.includes("note_interne") && filled(f.infoInterne)) {
    add(COMMUNICATION_TASKS.note_interne.title, `Éléments à y faire figurer : ${f.infoInterne.trim()}`, 7);
  }
  if (filled(f.communication)) {
    add("Transmettre les éléments au service communication", f.communication.trim(), 5, "communication");
  }
  if (f.budgetStatus === "chiffre" && f.budgetLines.some((l) => l.payer === "familles")) {
    add("Suivre la participation des familles", "Vérifier avec le service financier les modalités de collecte.", 5, "finance");
  }
  return proposals;
}

/** Propositions issues des modèles de l'établissement applicables à ce type d'action. */
export function proposeFromTemplates(templates: TaskTemplate[], f: FicheData): TaskProposal[] {
  return templates
    .filter((t) => t.actionType === null || t.actionType === f.actionType)
    .map((t) => ({
      title: t.title,
      description: t.description,
      dueDate: dueDateFrom(f.startDate, t.daysBefore),
      role: t.role,
    }));
}

/** Nettoie une proposition venue d'un fournisseur d'IA : jamais de date ni de rôle inventés. */
export function sanitizeProposal(raw: unknown, reference: string | null): TaskProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.titre === "string" ? r.titre.trim().slice(0, 200) : "";
  if (title.length < 3) return null;
  const description = typeof r.description === "string" ? r.description.trim().slice(0, 1000) : "";
  const days = typeof r.jours_avant === "number" && Number.isInteger(r.jours_avant) && Math.abs(r.jours_avant) <= 365 ? r.jours_avant : null;
  const role = typeof r.role === "string" && (ROLES as readonly string[]).includes(r.role) ? (r.role as Role) : null;
  return { title, description, dueDate: dueDateFrom(reference, days), role };
}

// ── Progression ──────────────────────────────────────────────────────────────

export type TaskProgress = { total: number; done: number; late: number; percent: number };

export function isLate(task: { status: TaskStatus; dueDate: string | null }, today: string): boolean {
  return task.status !== "terminee" && task.dueDate !== null && task.dueDate < today;
}

export function taskProgress(tasks: { status: TaskStatus; dueDate: string | null }[], today: string): TaskProgress {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "terminee").length;
  const late = tasks.filter((t) => isLate(t, today)).length;
  return { total, done, late, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

// ── Changements d'état ───────────────────────────────────────────────────────

export type TaskCapabilities = {
  /** Équipe du projet : peut tout modifier. */
  manager: boolean;
  assignee: boolean;
  validator: boolean;
};

/**
 * États que la personne peut donner à la tâche. Une tâche dotée d'un
 * validateur ne peut être terminée que par lui (ou par l'équipe du projet).
 */
export function allowedTransitions(
  task: { status: TaskStatus; hasValidator: boolean },
  who: TaskCapabilities,
): TaskStatus[] {
  const targets = new Set<TaskStatus>();
  if (who.manager) for (const s of ["a_faire", "en_cours", "a_verifier", "terminee"] as const) targets.add(s);
  if (who.assignee) {
    if (task.status === "a_faire" || task.status === "en_cours") {
      targets.add("a_faire");
      targets.add("en_cours");
      targets.add(task.hasValidator ? "a_verifier" : "terminee");
    }
    if (task.status === "a_verifier") targets.add("en_cours");
    if (task.status === "terminee" && !task.hasValidator) targets.add("en_cours");
  }
  if (who.validator && task.status === "a_verifier") {
    targets.add("terminee");
    targets.add("en_cours");
  }
  if (!task.hasValidator) targets.delete("a_verifier");
  targets.delete(task.status);
  return [...targets];
}
