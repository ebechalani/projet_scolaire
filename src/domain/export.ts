// Modèle commun aux exports Word et PDF : le contenu est décrit une seule fois,
// puis mis en forme par chaque moteur.

import type { BudgetSummary } from "./budget";
import { formatDateLong } from "./dates";
import type { FicheData } from "./fiche";
import { budgetLinesText, ficheSections, type FicheLabels } from "./fiche-lecture";

export type ExportBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "fields"; items: { label: string; value: string }[] }
  | { type: "list"; items: string[] };

export type ExportSchool = {
  name: string;
  address: string | null;
  contact: string | null;
  brandColor: string;
};

export type ExportDocument = {
  school: ExportSchool;
  title: string;
  /** Mention bien visible pour tout ce qui n'est pas définitif. */
  draftNotice: string | null;
  dateLine: string;
  blocks: ExportBlock[];
  /** Nom de fichier sans extension. */
  fileName: string;
};

export function exportFileName(title: string): string {
  const base = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return base || "document";
}

/** Document rédigé (circulaire, message, note, programme) : le texte tel qu'il a été relu. */
export function buildDocumentExport(input: {
  school: ExportSchool;
  title: string;
  content: string;
  finalized: boolean;
  needsReview: boolean;
  today: string;
}): ExportDocument {
  const draftNotice = input.needsReview
    ? "PROJET — document à revérifier, ne pas diffuser"
    : !input.finalized
      ? "PROJET — document non finalisé, ne pas diffuser"
      : null;
  return {
    school: input.school,
    title: input.title,
    draftNotice,
    dateLine: `Le ${formatDateLong(input.today)}`,
    blocks: [{ type: "paragraph", text: input.content }],
    fileName: exportFileName(input.title),
  };
}

/**
 * Fiche action complète : document interne. Les notes internes n'y figurent
 * que si `internalNotes` est vrai.
 */
export function buildFicheExport(input: {
  school: ExportSchool;
  fiche: FicheData;
  budget: BudgetSummary;
  labels: FicheLabels;
  statusLabel: string;
  /** Vrai tant que la fiche n'est pas validée. */
  draft: boolean;
  versionLabel: string;
  today: string;
  internalNotes: boolean;
  visas: string[];
  pieces: string[];
}): ExportDocument {
  const blocks: ExportBlock[] = [];
  blocks.push({
    type: "fields",
    items: [
      { label: "État du dossier", value: input.statusLabel },
      { label: "Version", value: input.versionLabel },
      { label: "Organisateur", value: input.labels.organizerName },
    ],
  });
  for (const section of ficheSections(input.fiche, input.labels, { internalNotes: input.internalNotes })) {
    blocks.push({ type: "heading", text: section.label });
    blocks.push({ type: "fields", items: section.items.map((i) => ({ label: i.label, value: i.value || "—" })) });
  }
  const budget = budgetLinesText(input.fiche, input.budget);
  blocks.push({ type: "heading", text: "Budget (besoins exprimés par l'organisateur)" });
  blocks.push({ type: "paragraph", text: budget.status });
  if (budget.lines.length > 0) blocks.push({ type: "list", items: budget.lines });
  if (budget.totals.length > 0) blocks.push({ type: "list", items: budget.totals });
  if (input.visas.length > 0) {
    blocks.push({ type: "heading", text: "Validations" });
    blocks.push({ type: "list", items: input.visas });
  }
  if (input.pieces.length > 0) {
    blocks.push({ type: "heading", text: "Pièces jointes au dossier" });
    blocks.push({ type: "list", items: input.pieces });
  }
  const title = `Fiche action — ${input.fiche.title.trim() || "(sans titre)"}`;
  return {
    school: input.school,
    title,
    draftNotice: input.draft ? `DOCUMENT DE TRAVAIL — ${input.statusLabel.toLowerCase()}, fiche non validée` : null,
    dateLine: `Édité le ${formatDateLong(input.today)}`,
    blocks,
    fileName: exportFileName(title),
  };
}
