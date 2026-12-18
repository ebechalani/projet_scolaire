// Modèle commun aux exports Word et PDF : le contenu est décrit une seule fois,
// puis mis en forme par chaque moteur.

import { formatAmount, toCents, type BudgetSummary, type FinanceLineInput, type FinanceTotals } from "./budget";
import { formatDateLong, formatPeriod, formatTime } from "./dates";
import { effectiveEndDate, fieldApplies, fieldLabel, type FicheData, type FicheField } from "./fiche";
import { budgetLinesText, datePendingText, displayField, fieldTitle, type FicheLabels } from "./fiche-lecture";
import { ACTION_TYPE_LABELS, type StepStatus } from "./referentiel";

/** Cellule d'un tableau : un titre facultatif en gras, puis le texte. */
export type ExportCell = { title?: string; text: string; bold?: boolean; span?: number; align?: "left" | "center" };

export type ExportFormRow = { label: string; value: string };
/** Groupe de lignes d'un formulaire ; son libellé s'écrit verticalement à gauche. */
export type ExportFormGroup = { label: string | null; rows: ExportFormRow[] };

export type ExportBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "note"; text: string }
  | { type: "fields"; items: { label: string; value: string }[] }
  | { type: "list"; items: string[] }
  /** Formulaire à deux colonnes (rubrique, réponse), lignes regroupées. */
  | { type: "form"; groups: ExportFormGroup[] }
  /** Tableau simple ; `widths` donne la part de chaque colonne (somme : 1). */
  | { type: "grid"; widths: number[]; rows: { cells: ExportCell[]; minHeight?: number }[]; keepTogether?: boolean };

export type ExportSchool = {
  name: string;
  address: string | null;
  contact: string | null;
  brandColor: string;
};

export type ExportDocument = {
  school: ExportSchool;
  title: string;
  /** Titre inscrit dans les propriétés du fichier, s'il diffère du titre affiché. */
  metaTitle?: string;
  /** Ligne centrée au-dessus du titre (« Année scolaire 2026-2027 »). */
  overline?: string | null;
  /** Titre centré dans un cadre, comme sur le formulaire papier. */
  titleBoxed?: boolean;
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

/** Bilan annuel : titres de rubrique et paragraphes, suivis de la note de méthode. */
export function buildReportExport(input: {
  school: ExportSchool;
  title: string;
  sections: { heading: string; paragraphs: string[] }[];
  note: string;
  today: string;
}): ExportDocument {
  return {
    school: input.school,
    title: input.title,
    draftNotice: null,
    dateLine: `Le ${formatDateLong(input.today)}`,
    blocks: [
      ...input.sections.flatMap((section): ExportBlock[] => [
        { type: "heading", text: section.heading },
        ...section.paragraphs.map((text): ExportBlock => ({ type: "paragraph", text })),
      ]),
      { type: "note", text: input.note },
    ],
    fileName: exportFileName(input.title),
  };
}

export type ExportVisa = {
  label: string;
  status: StepStatus;
  decidedByName: string | null;
  /** Date de la décision, déjà mise en forme. */
  decidedOn: string | null;
  comment: string | null;
};

const CHECKED = "☒";
const EMPTY = "☐";
const bullets = (items: string[]) => items.map((item) => `• ${item}`).join("\n");
const joined = (parts: (string | null | undefined)[], separator = "\n") => parts.filter((p) => p && p.trim() !== "").join(separator);

/**
 * Lignes de la fiche, dans l'ordre du formulaire papier de l'établissement
 * (« Pourquoi ? », « Pour qui ? », « Quoi ? Comment ? Où ? Quand ? »). Les
 * rubriques propres à l'application s'ajoutent dans le groupe correspondant,
 * uniquement lorsqu'elles sont renseignées.
 */
export function ficheFormGroups(
  f: FicheData,
  labels: FicheLabels,
  budget: BudgetSummary,
  options: { internalNotes: boolean; pieces: string[] },
): ExportFormGroup[] {
  const value = (field: FicheField) => (fieldApplies(field, f.actionType) ? displayField(field, f, labels).trim() : "");
  const names = (ids: string[]) => ids.map((id) => labels.names[id]).filter((name): name is string => Boolean(name));
  const row = (label: string, text: string): ExportFormRow => ({ label, value: text.trim() || "—" });
  /** Rubrique hors modèle papier : seulement si elle est renseignée. */
  const extras = (...fields: FicheField[]): ExportFormRow[] =>
    fields.flatMap((field) => (value(field) ? [{ label: fieldTitle(field, f), value: value(field) }] : []));

  const times = [
    f.startTime && fieldApplies("startTime", f.actionType) ? `${fieldLabel("startTime", f.actionType)} : ${formatTime(f.startTime)}` : "",
    f.endTime && fieldApplies("endTime", f.actionType) ? `${fieldLabel("endTime", f.actionType)} : ${formatTime(f.endTime)}` : "",
  ];
  const money = budgetLinesText(f, budget);

  return [
    {
      label: null,
      rows: [
        row("Intitulé de l'action", f.title),
        row("Type de l'action", joined([f.actionType ? ACTION_TYPE_LABELS[f.actionType] : "", value("nature"), ...names(f.disciplineIds)], " – ")),
        row("Date de préparation", value("preparation")),
        ...extras("eventId"),
        row("Organisateur", joined([labels.organizerName, f.coorganizerIds.length > 0 ? `Coorganisateurs : ${names(f.coorganizerIds).join(", ")}` : ""])),
      ],
    },
    {
      label: "Pourquoi ?",
      rows: [
        row("Pourquoi ?", f.justification),
        row("Axe relatif du PE *", bullets(names(f.axisIds))),
        row("Objectifs visés du PE *", bullets(names(f.peObjectiveIds))),
        row("Objectifs de l'action", f.objectifs),
        row("Parcours et ODD visés", bullets([...names(f.pathIds), ...value("odd").split("\n").filter(Boolean).map((line) => `ODD ${line.replace(". ", " : ")}`)])),
        ...extras("competenceIds", "competences"),
      ],
    },
    {
      label: "Pour qui ?",
      rows: [
        row("Classe(s) concernée(s)", joined([names(f.classIds).join(", "), f.groupes])),
        row("Effectif", value("headcount")),
        row("Accompagnateur(s)", joined([names(f.accompanistIds).join(", "), f.accompagnateursExternes])),
        row("Intervenants extérieurs éventuels", value("intervenants")),
      ],
    },
    {
      label: "Quoi ? Comment ? Où ? Quand ?",
      rows: [
        row("Date de l'action", f.datePending ? datePendingText(f) : formatPeriod(f.startDate, effectiveEndDate(f), null, null)),
        row("Lieu", joined([value("roomId"), f.location], " — ")),
        row("Descriptif de l'action", f.description),
        row("Horaire", joined(times)),
        ...extras("transport", "meetingPoint", "programme", "equipe", "reservations", "etapes", "hebergement", "documentsAttendus", "reunionParents", "reunionSupport"),
        row("Matériels", f.materiel),
        row("Besoins en informatique", f.informatique),
        ...extras("locaux", "communicationNeeds", "communication", "infoInterne", "perturbations", "coursPerturbes", "remplacements", "formation"),
        row("Moyens financiers nécessaires", joined([f.besoinsFinanciers, money.status, ...money.lines.map((line) => `• ${line}`), ...money.totals])),
        row("Critères d'évaluation", f.indicateurs),
        ...(options.pieces.length > 0 ? [{ label: "Pièces jointes au dossier", value: bullets(options.pieces) }] : []),
        ...(options.internalNotes ? extras("notesInternes") : []),
      ],
    },
  ];
}

type MoneyLine = { label: string; amount: string };

/**
 * « Partie réservée au service financier » : recettes et dépenses. Tant que le
 * service financier n'a rien saisi, elles découlent des besoins exprimés par
 * l'organisateur (chaque dépense est financée par l'établissement ou les familles).
 */
export function financeGrid(input: {
  fiche: FicheData;
  budget: BudgetSummary;
  finance: { lines: FinanceLineInput[]; totals: FinanceTotals[]; notes: string | null };
}): { block: ExportBlock; source: string } {
  const { fiche, budget, finance } = input;
  const amount = (value: number | null, currency: string) => (value !== null && currency ? formatAmount(toCents(value), currency) : "—");
  let receipts: MoneyLine[] = [];
  let expenses: MoneyLine[] = [];
  let totalReceipts = "";
  let totalExpenses = "";
  let source: string;

  if (finance.lines.length > 0) {
    const phase = (line: FinanceLineInput) => (line.phase === "realise" ? " (réalisé)" : "");
    const line = (l: FinanceLineInput): MoneyLine => ({ label: `${l.label}${phase(l)}`, amount: amount(l.amount, l.currency) });
    receipts = finance.lines.filter((l) => l.nature === "recette").map(line);
    expenses = finance.lines.filter((l) => l.nature === "depense").map(line);
    const total = (pick: (t: FinanceTotals) => number) =>
      finance.totals.map((t) => `${formatAmount(pick(t), t.currency)}${t.phase === "realise" ? " (réalisé)" : ""}`).join("\n");
    totalReceipts = total((t) => t.recettesCents);
    totalExpenses = total((t) => t.depensesCents);
    source = "Recettes et dépenses saisies par le service financier.";
  } else if (fiche.budgetStatus === "chiffre") {
    expenses = fiche.budgetLines.map((l) => ({
      label: `${l.label}${l.basis === "par_eleve" ? " (par élève)" : ""}`,
      amount: amount(l.amount, l.currency),
    }));
    for (const t of budget.totals) {
      if (t.familiesCents > 0) {
        receipts.push({
          label: `Participation des familles${t.familyPerStudentCents > 0 ? ` (${formatAmount(t.familyPerStudentCents, t.currency)} par élève)` : ""}`,
          amount: formatAmount(t.familiesCents, t.currency),
        });
      }
      if (t.schoolCents > 0) receipts.push({ label: "Budget de l'établissement", amount: formatAmount(t.schoolCents, t.currency) });
    }
    totalReceipts = budget.totals.map((t) => formatAmount(t.totalCents, t.currency)).join("\n");
    totalExpenses = totalReceipts;
    source = "Recettes et dépenses établies d'après les besoins exprimés par l'organisateur ; le service financier n'a pas encore renseigné sa section.";
  } else {
    const status = fiche.budgetStatus === "gratuit" ? "Action gratuite" : fiche.budgetStatus === "inconnu" ? "Montant pas encore connu" : "Budget non renseigné";
    expenses = [{ label: status, amount: "" }];
    source = fiche.budgetStatus === "gratuit" ? "Action déclarée gratuite par l'organisateur." : "";
  }

  // Trois lignes au moins, comme sur le formulaire papier, pour une saisie à la main.
  const count = Math.max(3, receipts.length, expenses.length);
  const rows: { cells: ExportCell[]; minHeight?: number }[] = [
    { cells: [{ text: "Budget", bold: true, span: 4, align: "center" }] },
    { cells: [{ text: "Recettes", bold: true, span: 2, align: "center" }, { text: "Dépenses", bold: true, span: 2, align: "center" }] },
  ];
  for (let i = 0; i < count; i += 1) {
    rows.push({
      minHeight: 22,
      cells: [
        { text: receipts[i]?.label ?? "" },
        { text: receipts[i]?.amount ?? "" },
        { text: expenses[i]?.label ?? "" },
        { text: expenses[i]?.amount ?? "" },
      ],
    });
  }
  rows.push({ cells: [{ text: "Total :", bold: true }, { text: totalReceipts, bold: true }, { text: "Total :", bold: true }, { text: totalExpenses, bold: true }] });
  rows.push({ minHeight: 34, cells: [{ text: "Remarques éventuelles :", bold: true }, { text: finance.notes ?? "", span: 3 }] });
  return { block: { type: "grid", widths: [0.29, 0.21, 0.29, 0.21], rows }, source };
}

/** Cases de visa : une par étape du circuit de la version en cours. */
export function visaBlocks(visas: ExportVisa[]): ExportBlock[] {
  if (visas.length === 0) {
    return [{ type: "note", text: "Le circuit de validation est déterminé au dépôt de la fiche : aucun visa n'est encore demandé." }];
  }
  const cell = (visa: ExportVisa): ExportCell => ({
    title: visa.label,
    text: [
      `Validé : ${visa.status === "validee" ? CHECKED : EMPTY}`,
      `Refusé : ${visa.status === "refusee" ? CHECKED : EMPTY}`,
      visa.status === "complements" ? "Compléments demandés" : "",
      `Signature : ${visa.decidedByName && visa.status !== "a_venir" && visa.decidedOn ? `${visa.decidedByName} (visa électronique)` : ""}`,
      `Date : ${visa.decidedOn ?? ""}`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
  const rows: { cells: ExportCell[]; minHeight?: number }[] = [];
  for (let i = 0; i < visas.length; i += 3) {
    const cells = visas.slice(i, i + 3).map(cell);
    while (cells.length < 3) cells.push({ text: "" });
    rows.push({ cells, minHeight: 120 });
  }
  const refusals = visas.filter((v) => v.status === "refusee" && v.comment).map((v) => `${v.label} : ${v.comment}`);
  rows.push({ minHeight: 40, cells: [{ text: "Si refus, raison(s) de la décision", bold: true }, { text: refusals.join("\n"), span: 2 }] });
  return [{ type: "grid", widths: [1, 1, 1], rows, keepTogether: true }];
}

/**
 * Fiche action complète, présentée comme le formulaire papier de
 * l'établissement. Document interne : les notes internes et les remarques du
 * service financier n'y figurent que pour les personnes autorisées à les lire.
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
  finance: { lines: FinanceLineInput[]; totals: FinanceTotals[]; notes: string | null };
  visas: ExportVisa[];
  pieces: string[];
}): ExportDocument {
  const year = input.fiche.schoolYearId ? input.labels.names[input.fiche.schoolYearId] : "";
  const finance = financeGrid({ fiche: input.fiche, budget: input.budget, finance: input.finance });
  const blocks: ExportBlock[] = [
    { type: "form", groups: ficheFormGroups(input.fiche, input.labels, input.budget, { internalNotes: input.internalNotes, pieces: input.pieces }) },
    { type: "note", text: "* PE : projet d'établissement" },
    { type: "heading", text: "Partie réservée au service financier" },
    finance.block,
    ...(finance.source ? [{ type: "note" as const, text: finance.source }] : []),
    ...visaBlocks(input.visas),
  ];
  const title = input.fiche.title.trim() || "(sans titre)";
  return {
    school: input.school,
    title: "Fiche action",
    metaTitle: `Fiche action — ${title}`,
    overline: year ? `Année scolaire ${year.replace(/^année scolaire\s*/i, "")}` : null,
    titleBoxed: true,
    draftNotice: input.draft ? `DOCUMENT DE TRAVAIL — ${input.statusLabel.toLowerCase()}, fiche non validée` : null,
    dateLine: `${input.statusLabel} · ${input.versionLabel} · édité le ${formatDateLong(input.today)}`,
    blocks,
    fileName: exportFileName(`Fiche action — ${title}`),
  };
}
