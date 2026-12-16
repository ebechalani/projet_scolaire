// Dates civiles (AAAA-MM-JJ) et heures (HH:MM) manipulées sans fuseau implicite.

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

export const JOURS_COURTS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function parseIso(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = parseIso(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

/** « mardi 9 février 2027 » */
export function formatDateLong(date: string): string {
  const d = parseIso(date);
  const day = d.getUTCDate();
  return `${JOURS[d.getUTCDay()]} ${day === 1 ? "1er" : day} ${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** « 9 févr. 2027 » */
export function formatDateShort(date: string): string {
  const d = parseIso(date);
  const day = d.getUTCDate();
  return `${day === 1 ? "1er" : day} ${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatMonthYear(year: number, month: number): string {
  return `${MOIS[month - 1]} ${year}`;
}

export function monthName(month: number): string {
  return MOIS[month - 1];
}

/** « 8 h », « 13 h 30 » */
export function formatTime(time: string | null | undefined): string {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

export function normalizeTime(time: string | null | undefined): string | null {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** « mardi 9 février 2027, de 8 h à 13 h » ou « du … au … » */
export function formatPeriod(
  startDate: string | null,
  endDate: string | null,
  startTime: string | null,
  endTime: string | null,
): string {
  if (!startDate) return "";
  const sameDay = !endDate || endDate === startDate;
  if (sameDay) {
    let text = formatDateLong(startDate);
    if (startTime && endTime) text += `, de ${formatTime(startTime)} à ${formatTime(endTime)}`;
    else if (startTime) text += `, à partir de ${formatTime(startTime)}`;
    return text;
  }
  let text = `du ${formatDateLong(startDate)}`;
  if (startTime) text += ` (${formatTime(startTime)})`;
  text += ` au ${formatDateLong(endDate!)}`;
  if (endTime) text += ` (${formatTime(endTime)})`;
  return text;
}

/** Date civile du jour dans un fuseau donné. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** « 12 janvier 2027 à 14 h 05 » dans le fuseau de l'établissement. */
export function formatInstant(instant: Date | string, timezone: string): string {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const iso = `${get("year")}-${get("month")}-${get("day")}`;
  return `${formatDateShort(iso)} à ${formatTime(`${get("hour")}:${get("minute")}`)}`;
}

/** Lundi de la semaine contenant la date. */
export function startOfWeek(date: string): string {
  const d = parseIso(date);
  const dow = (d.getUTCDay() + 6) % 7; // lundi = 0
  return addDays(date, -dow);
}

/** Grille du mois : semaines complètes du lundi au dimanche. */
export function monthGrid(year: number, month: number): string[][] {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  let cursor = startOfWeek(first);
  const weeks: string[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: string[] = [];
    for (let d = 0; d < 7; d++) {
      week.push(cursor);
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
    const next = parseIso(cursor);
    if (next.getUTCMonth() !== month - 1 && w >= 3) break;
  }
  return weeks;
}
