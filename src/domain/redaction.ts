// « Préparer un document » : données utiles selon le destinataire et gabarits
// locaux sans IA pour le message court, la note au personnel et le programme.

import { A_COMPLETER, factsFingerprint, renderCirculaireTemplate, type CirculaireFacts } from "./circulaire";
import { formatDateLong, formatPeriod, formatTime } from "./dates";
import { DOCUMENT_KIND_LABELS, type DocumentKind } from "./referentiel";

/** Informations réservées au personnel : jamais reprises dans un document pour les familles. */
export type StaffFacts = {
  accompagnateurs: string[];
  intervenants: string;
  /** Cours perturbés, déjà mis en forme. */
  perturbations: string[];
  coursPerturbes: string;
  remplacements: string;
  materiel: string;
  locaux: string;
  /** « Éléments pour la note d'information interne » saisis dans la fiche. */
  infoInterne: string;
};

export type DocumentFacts = CirculaireFacts & {
  /** Étapes jour par jour (voyage) ; null si sans objet. */
  etapes: string | null;
  reunion: string | null;
  staff: StaffFacts;
};

export const FAMILY_KINDS: DocumentKind[] = ["circulaire", "message_familles"];

export function isFamilyDocument(kind: DocumentKind): boolean {
  return FAMILY_KINDS.includes(kind);
}

export function defaultDocumentTitle(kind: DocumentKind, projectTitle: string): string {
  return `${DOCUMENT_KIND_LABELS[kind]} — ${projectTitle || "(sans titre)"}`;
}

const orBlank = (value: string | null | undefined) => (value && value.trim() !== "" ? value.trim() : A_COMPLETER);

function period(facts: CirculaireFacts): string {
  return facts.startDate ? formatPeriod(facts.startDate, facts.endDate, facts.startTime, facts.endTime) : A_COMPLETER;
}

function publicShort(facts: CirculaireFacts): string {
  const parts = [...facts.classes];
  if (facts.groupes) parts.push(facts.groupes);
  return parts.length > 0 ? parts.join(", ") : A_COMPLETER;
}

/** Message court aux familles : quelques lignes, mêmes informations que la circulaire. */
export function renderMessageTemplate(facts: DocumentFacts): string {
  const lines: string[] = [];
  lines.push("Chers parents,");
  lines.push("");
  lines.push(`« ${orBlank(facts.title)} » aura lieu ${facts.startDate ? `le ${period(facts)}` : A_COMPLETER} pour ${publicShort(facts)}.`);
  lines.push(`Lieu : ${orBlank(facts.location)}.`);
  if (facts.meetingPoint !== null) lines.push(`Rendez-vous : ${orBlank(facts.meetingPoint)}.`);
  if (facts.transport !== null) lines.push(`Transport : ${orBlank(facts.transport)}.`);
  lines.push(`Participation des familles : ${facts.familyContribution}.`.replace(/\.\.$/, "."));
  lines.push("");
  lines.push("Une circulaire détaillée vous est transmise par ailleurs.");
  lines.push("");
  lines.push(orBlank(facts.organizerName));
  lines.push(facts.schoolName);
  return lines.join("\n");
}

/** Note au personnel : logistique interne, sans budget ni notes confidentielles. */
export function renderStaffNoteTemplate(facts: DocumentFacts): string {
  const s = facts.staff;
  const lines: string[] = [];
  lines.push(facts.schoolName);
  lines.push("");
  lines.push("NOTE AU PERSONNEL");
  lines.push(`Objet : ${orBlank(facts.title)}`);
  lines.push("");
  lines.push(`Action : ${orBlank(facts.title)}${facts.typeLabel ? ` (${facts.typeLabel.toLowerCase()})` : ""}`);
  lines.push(`Date : ${period(facts)}`);
  lines.push(`Public : ${publicShort(facts)}`);
  lines.push(`Lieu : ${orBlank(facts.location)}`);
  if (facts.transport !== null) lines.push(`Transport : ${orBlank(facts.transport)}`);
  if (facts.meetingPoint !== null) lines.push(`Lieu de rendez-vous : ${orBlank(facts.meetingPoint)}`);
  lines.push(`Organisation : ${orBlank(facts.organizerName)}`);
  lines.push(`Accompagnateurs : ${s.accompagnateurs.length > 0 ? s.accompagnateurs.join(", ") : A_COMPLETER}`);
  if (s.intervenants) lines.push(`Intervenants extérieurs : ${s.intervenants}`);
  if (s.infoInterne) {
    lines.push("");
    lines.push("Informations pour les équipes :");
    lines.push(s.infoInterne);
  }
  lines.push("");
  lines.push("Cours perturbés :");
  if (s.perturbations.length > 0) for (const p of s.perturbations) lines.push(`- ${p}`);
  else lines.push(s.coursPerturbes ? s.coursPerturbes : "Aucun cours perturbé signalé dans la fiche.");
  if (s.perturbations.length > 0 && s.coursPerturbes) lines.push(s.coursPerturbes);
  if (s.remplacements) {
    lines.push("");
    lines.push("Remplacements à prévoir (à confirmer par la vie scolaire) :");
    lines.push(s.remplacements);
  }
  if (s.materiel || s.locaux) {
    lines.push("");
    lines.push("Moyens :");
    if (s.materiel) lines.push(`Matériel : ${s.materiel}`);
    if (s.locaux) lines.push(`Locaux : ${s.locaux}`);
  }
  lines.push("");
  lines.push("Merci de signaler toute difficulté à l'organisateur.");
  return lines.join("\n");
}

/** Programme : reprend ce qui a été saisi, sans rien inventer. */
export function renderProgrammeTemplate(facts: DocumentFacts): string {
  const lines: string[] = [];
  lines.push(`PROGRAMME — ${orBlank(facts.title)}`);
  lines.push("");
  lines.push(`Date : ${period(facts)}`);
  lines.push(`Public : ${publicShort(facts)}`);
  lines.push(`Lieu : ${orBlank(facts.location)}`);
  if (facts.meetingPoint !== null) {
    lines.push(`Lieu de rendez-vous : ${orBlank(facts.meetingPoint)}${facts.startTime ? ` à ${formatTime(facts.startTime)}` : ""}`);
  }
  if (facts.transport !== null) lines.push(`Transport : ${orBlank(facts.transport)}`);
  lines.push("");
  lines.push("Déroulement :");
  lines.push(orBlank(facts.programme));
  if (facts.etapes !== null) {
    lines.push("");
    lines.push("Étapes jour par jour :");
    lines.push(orBlank(facts.etapes));
  }
  if (facts.reunion) {
    lines.push("");
    lines.push(`Réunion des parents : ${facts.reunion}`);
  }
  if (facts.endTime && (!facts.endDate || facts.endDate === facts.startDate)) {
    lines.push("");
    lines.push(`Fin ou retour : ${formatTime(facts.endTime)}`);
  } else if (facts.endDate && facts.endDate !== facts.startDate) {
    lines.push("");
    lines.push(`Retour : ${formatDateLong(facts.endDate)}${facts.endTime ? ` (${formatTime(facts.endTime)})` : ""}`);
  }
  return lines.join("\n");
}

/** Gabarit local du document demandé : aucune donnée ne quitte l'application. */
export function renderTemplate(kind: DocumentKind, facts: DocumentFacts): string {
  switch (kind) {
    case "circulaire":
      return renderCirculaireTemplate(facts);
    case "message_familles":
      return renderMessageTemplate(facts);
    case "note_personnel":
      return renderStaffNoteTemplate(facts);
    case "programme":
      return renderProgrammeTemplate(facts);
  }
}

/**
 * Empreinte des données reprises dans un document : si elle change, le document
 * est « À revérifier ». Un document pour les familles ne dépend pas des
 * informations réservées au personnel.
 */
export function documentFingerprint(kind: DocumentKind, facts: DocumentFacts): string {
  const base = factsFingerprint(facts);
  if (isFamilyDocument(kind)) return base;
  if (kind === "programme") return JSON.stringify([base, facts.programme, facts.etapes, facts.reunion]);
  return JSON.stringify([base, facts.staff]);
}

// ── Reformulation d'une sélection ────────────────────────────────────────────

export const REWRITE_MODES = ["corriger", "simplifier", "raccourcir", "soutenu"] as const;
export type RewriteMode = (typeof REWRITE_MODES)[number];
export const REWRITE_MODE_LABELS: Record<RewriteMode, string> = {
  corriger: "Corriger l'orthographe et la grammaire",
  simplifier: "Simplifier",
  raccourcir: "Raccourcir",
  soutenu: "Ton plus soutenu",
};
