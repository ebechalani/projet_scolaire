// « Vérifier le dossier » : contrôles déterministes entre la fiche et le texte
// d'un document. Aucune IA n'intervient ici ; chaque écart montre les deux valeurs.

import type { BudgetSummary } from "./budget";
import { formatAmount } from "./budget";
import { addDays, formatDateLong, formatTime, isIsoDate } from "./dates";
import type { BudgetStatus, DocumentKind } from "./referentiel";

export const A_COMPLETER_MARK = "[à compléter]";

export type VerificationFacts = {
  startDate: string | null;
  endDate: string | null;
  /** Autres dates légitimes (réunion des parents, par exemple). */
  extraDates: string[];
  startTime: string | null;
  endTime: string | null;
  /** Classes de la fiche. */
  classNames: string[];
  /** Autres classes de l'établissement (pour repérer une classe citée à tort). */
  otherClassNames: string[];
  /** Classes dont un cours est perturbé : légitimes dans une note au personnel seulement. */
  disruptedClassNames: string[];
  /** Lieu ou destination, salle réservée. */
  places: string[];
  meetingPoint: string | null;
  budgetStatus: BudgetStatus;
  budget: BudgetSummary;
  familyContribution: string;
  /** Codes des devises de l'établissement. */
  currencies: string[];
};

export type FindingField = "date" | "horaire" | "classe" | "lieu" | "rendez_vous" | "tarif" | "a_completer";

export const FINDING_FIELD_LABELS: Record<FindingField, string> = {
  date: "Date",
  horaire: "Horaire",
  classe: "Classe",
  lieu: "Lieu",
  rendez_vous: "Lieu de rendez-vous",
  tarif: "Tarif",
  a_completer: "Mention à compléter",
};

export type Finding = {
  field: FindingField;
  /** « contradiction » : deux valeurs s'opposent ; « a_verifier » : un doute à lever. */
  level: "contradiction" | "a_verifier";
  ficheValue: string;
  documentValue: string;
  message: string;
};

// ── Extraction ───────────────────────────────────────────────────────────────

const MONTHS: [RegExp, number][] = [
  [/^janvier$/, 1], [/^f[ée]vrier$/, 2], [/^mars$/, 3], [/^avril$/, 4], [/^mai$/, 5], [/^juin$/, 6],
  [/^juillet$/, 7], [/^ao[uû]t$/, 8], [/^septembre$/, 9], [/^octobre$/, 10], [/^novembre$/, 11], [/^d[ée]cembre$/, 12],
];
const MONTH_PATTERN = "janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre";

export type MentionedDate = { month: number; day: number; year: number | null; raw: string };

const pad = (n: number) => String(n).padStart(2, "0");

export function extractDates(text: string): MentionedDate[] {
  const found: MentionedDate[] = [];
  const written = new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})(?:er)?\\s+(${MONTH_PATTERN})(?:\\s+(\\d{4}))?(?![\\p{L}\\d])`, "giu");
  for (const m of text.matchAll(written)) {
    const day = Number(m[1]);
    const month = MONTHS.find(([re]) => re.test(m[2].toLowerCase()))?.[1];
    if (!month || day < 1 || day > 31) continue;
    found.push({ day, month, year: m[3] ? Number(m[3]) : null, raw: m[0].replace(/\s+/g, " ") });
  }
  // Une date en fin de phrase (« avant le 02/02/2027. ») doit être reconnue.
  const numeric = /(?<!\d)(?<!\d[/.])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?!\d|[/.]\d)/g;
  for (const m of text.matchAll(numeric)) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    found.push({ day, month, year: Number(m[3]), raw: m[0] });
  }
  return found;
}

/** Heures citées, au format HH:MM. « 8 h », « 8h30 », « 13 h 00 », « 08:00 ». */
export function extractTimes(text: string): string[] {
  const found = new Set<string>();
  const add = (h: number, m: number) => {
    if (h <= 23 && m <= 59) found.add(`${pad(h)}:${pad(m)}`);
  };
  for (const m of text.matchAll(/(?<![\d:,.])(\d{1,2})\s?[hH]\s?(\d{2})?(?![\p{L}\d])/gu)) add(Number(m[1]), m[2] ? Number(m[2]) : 0);
  for (const m of text.matchAll(/(?<![\d:/.])(\d{1,2}):(\d{2})(?![\d:])/g)) add(Number(m[1]), Number(m[2]));
  return [...found].sort();
}

export type MentionedAmount = { cents: number; currency: string; raw: string };

function parseNumber(raw: string): number | null {
  let s = raw.replace(/[\s  ]/g, "");
  // « 1.200 » : séparateur de milliers ; « 12.50 » ou « 12,50 » : décimales.
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function extractAmounts(text: string, currencies: string[]): MentionedAmount[] {
  const codes = [...new Set(currencies.filter((c) => /^[A-Z]{3}$/.test(c)))];
  const symbols: Record<string, string> = { $: "USD", "€": "EUR" };
  const unit = [...codes, "\\$", "€"].join("|");
  const number = "\\d{1,3}(?:[\\s  .]\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
  const found: MentionedAmount[] = [];
  const push = (rawNumber: string, rawUnit: string, raw: string) => {
    const value = parseNumber(rawNumber);
    if (value === null) return;
    const currency = symbols[rawUnit] ?? rawUnit.toUpperCase();
    found.push({ cents: Math.round(value * 100), currency, raw: raw.replace(/\s+/g, " ").trim() });
  };
  for (const m of text.matchAll(new RegExp(`(?<![\\d.,])(${number})\\s?(${unit})(?![\\p{L}])`, "giu"))) push(m[1], m[2], m[0]);
  for (const m of text.matchAll(new RegExp(`(\\$|€)\\s?(${number})`, "g"))) push(m[2], m[1], m[0]);
  return found;
}

/** Comparaison souple : casse, accents, ponctuation et espaces ignorés. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mentionsClass(text: string, className: string): boolean {
  const parts = className.trim().split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (parts.length === 0 || parts[0] === "") return false;
  return new RegExp(`(?<![\\p{L}\\d])${parts.join("\\s*")}(?![\\p{L}\\d])`, "iu").test(text);
}

function lineValue(text: string, label: RegExp): string | null {
  for (const line of text.split("\n")) {
    const m = label.exec(line.trim());
    if (m && m[1].trim() !== "") return m[1].trim();
  }
  return null;
}

// ── Contrôles ────────────────────────────────────────────────────────────────

function allowedDays(facts: VerificationFacts): string[] {
  if (!facts.startDate) return [];
  const end = facts.endDate && facts.endDate >= facts.startDate ? facts.endDate : facts.startDate;
  const days: string[] = [];
  let cursor = facts.startDate;
  for (let i = 0; i < 62 && cursor <= end; i++) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return [...days, ...facts.extraDates.filter(isIsoDate)];
}

function ficheDatesText(facts: VerificationFacts): string {
  if (!facts.startDate) return "aucune date";
  const end = facts.endDate && facts.endDate > facts.startDate ? facts.endDate : null;
  return end ? `du ${formatDateLong(facts.startDate)} au ${formatDateLong(end)}` : formatDateLong(facts.startDate);
}

/** Compare un document avec la fiche. Renvoie la liste des écarts, éventuellement vide. */
export function verifyDocument(content: string, facts: VerificationFacts, kind: DocumentKind): Finding[] {
  const findings: Finding[] = [];
  const text = content.replace(/ /g, " ");

  // Dates
  if (facts.startDate) {
    const allowed = allowedDays(facts);
    const allowedMonthDay = new Set(allowed.map((d) => d.slice(5)));
    const mentioned = extractDates(text);
    const wrong = new Map<string, string>();
    let startSeen = false;
    for (const date of mentioned) {
      const monthDay = `${pad(date.month)}-${pad(date.day)}`;
      const ok = date.year === null ? allowedMonthDay.has(monthDay) : allowed.includes(`${date.year}-${monthDay}`);
      if (ok) {
        if (monthDay === facts.startDate.slice(5)) startSeen = true;
        continue;
      }
      const iso = date.year !== null ? `${date.year}-${monthDay}` : null;
      const shown = iso && isIsoDate(iso) ? formatDateLong(iso) : date.raw;
      wrong.set(shown, shown);
    }
    for (const shown of wrong.values()) {
      findings.push({
        field: "date",
        level: "contradiction",
        ficheValue: ficheDatesText(facts),
        documentValue: shown,
        message: `Le document mentionne le ${shown}, qui ne correspond pas aux dates de la fiche.`,
      });
    }
    if (wrong.size === 0 && !startSeen && (kind === "circulaire" || kind === "message_familles")) {
      findings.push({
        field: "date",
        level: "a_verifier",
        ficheValue: ficheDatesText(facts),
        documentValue: mentioned.length === 0 ? "aucune date mentionnée" : mentioned.map((d) => d.raw).join(", "),
        message: "La date de l'action n'apparaît pas dans le document.",
      });
    }
  }

  // Horaires : la fiche fait foi dès que le document cite des heures.
  const times = extractTimes(text);
  if (times.length > 0) {
    const shown = times.map((t) => formatTime(t)).join(", ");
    for (const [label, value] of [["début ou départ", facts.startTime], ["fin ou retour", facts.endTime]] as const) {
      if (value && !times.includes(value)) {
        findings.push({
          field: "horaire",
          level: "contradiction",
          ficheValue: `${label} : ${formatTime(value)}`,
          documentValue: shown,
          message: `L'heure de ${label} de la fiche (${formatTime(value)}) n'apparaît pas parmi les heures citées dans le document.`,
        });
      }
    }
  }

  // Classes
  const expected = kind === "note_personnel" ? [...facts.classNames, ...facts.disruptedClassNames] : facts.classNames;
  const foreign = facts.otherClassNames.filter((name) => !expected.includes(name) && mentionsClass(text, name));
  if (foreign.length > 0) {
    findings.push({
      field: "classe",
      level: "contradiction",
      ficheValue: facts.classNames.length > 0 ? facts.classNames.join(", ") : "aucune classe désignée",
      documentValue: foreign.join(", "),
      message: `Le document cite ${foreign.length > 1 ? "des classes qui ne figurent pas" : "une classe qui ne figure pas"} dans la fiche.`,
    });
  }

  // Lieu
  const normalized = normalizeText(text);
  const places = facts.places.map((p) => p.trim()).filter(Boolean);
  if (places.length > 0 && !places.some((p) => normalized.includes(normalizeText(p)))) {
    const inDocument = lineValue(text, /^(?:lieu|destination)\s*:\s*(.+)$/i);
    findings.push({
      field: "lieu",
      level: inDocument && inDocument !== A_COMPLETER_MARK ? "contradiction" : "a_verifier",
      ficheValue: places.join(" — "),
      documentValue: inDocument ?? "lieu de la fiche non mentionné",
      message: inDocument ? "Le lieu indiqué dans le document diffère de celui de la fiche." : "Le lieu de la fiche n'apparaît pas dans le document.",
    });
  }
  const meetingInDocument = lineValue(text, /^lieu de rendez-vous\s*:\s*(.+)$/i);
  if (facts.meetingPoint && facts.meetingPoint.trim() !== "" && meetingInDocument && meetingInDocument !== A_COMPLETER_MARK) {
    if (!normalizeText(meetingInDocument).includes(normalizeText(facts.meetingPoint)) && !normalizeText(facts.meetingPoint).includes(normalizeText(meetingInDocument))) {
      findings.push({
        field: "rendez_vous",
        level: "contradiction",
        ficheValue: facts.meetingPoint.trim(),
        documentValue: meetingInDocument,
        message: "Le lieu de rendez-vous du document diffère de celui de la fiche.",
      });
    }
  }

  // Tarif
  const amounts = extractAmounts(text, facts.currencies);
  if (amounts.length > 0) {
    const familyOnly = kind === "circulaire" || kind === "message_familles";
    const allowed = new Set<string>();
    if (facts.budgetStatus === "chiffre") {
      for (const t of facts.budget.totals) {
        for (const cents of [t.familyPerStudentCents, t.familyGlobalCents, t.familiesCents]) if (cents > 0) allowed.add(`${t.currency}:${cents}`);
        if (!familyOnly) for (const cents of [t.schoolCents, t.totalCents]) if (cents > 0) allowed.add(`${t.currency}:${cents}`);
      }
    }
    const seen = new Set<string>();
    for (const amount of amounts) {
      const key = `${amount.currency}:${amount.cents}`;
      if (allowed.has(key) || seen.has(key)) continue;
      seen.add(key);
      const shown = formatAmount(amount.cents, amount.currency);
      const unknown = facts.budgetStatus === "inconnu" || facts.budgetStatus === "non_renseigne";
      findings.push({
        field: "tarif",
        level: unknown ? "a_verifier" : "contradiction",
        ficheValue: facts.budgetStatus === "gratuit" ? "action gratuite" : unknown ? "budget non chiffré dans la fiche" : facts.familyContribution,
        documentValue: shown,
        message: unknown
          ? `Le document annonce ${shown} alors que la fiche ne chiffre pas encore le budget.`
          : `Le document annonce ${shown}, montant absent de la fiche.`,
      });
    }
  }

  // Mentions restées à compléter
  const blanks = text.split(A_COMPLETER_MARK).length - 1;
  if (blanks > 0) {
    findings.push({
      field: "a_completer",
      level: "a_verifier",
      ficheValue: "information absente de la fiche lors de la rédaction",
      documentValue: `${blanks} mention${blanks > 1 ? "s" : ""} « ${A_COMPLETER_MARK} »`,
      message: "Le document contient encore des informations à compléter avant diffusion.",
    });
  }

  return findings;
}
