// Événements de l'établissement (semaine thématique, journée portes ouvertes…) :
// programme chronologique des actions qui s'y rattachent.

import { formatDateLong, formatTime } from "./dates";

/** Ce qu'on sait d'une action au niveau « calendrier » : jamais le contenu du dossier. */
export type ProgrammeAction = {
  title: string;
  typeLabel: string;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  classNames: string[];
  location: string | null;
  /** Période envisagée quand la date n'est pas fixée. */
  pendingNote: string;
  /** « Prévisionnel », « Validée »… : une action non validée n'est jamais présentée comme acquise. */
  confirmed: boolean;
};

export function actionSlot(a: Pick<ProgrammeAction, "startDate" | "endDate" | "startTime" | "endTime">): string {
  const severalDays = a.endDate !== null && a.startDate !== null && a.endDate !== a.startDate;
  if (severalDays) return `jusqu'au ${formatDateLong(a.endDate as string)}`;
  if (a.startTime && a.endTime) return `${formatTime(a.startTime)} – ${formatTime(a.endTime)}`;
  if (a.startTime) return `à partir de ${formatTime(a.startTime)}`;
  return "Horaire à préciser";
}

/** Bornes de l'événement, déduites des actions datées. */
export function eventRange(actions: Pick<ProgrammeAction, "startDate" | "endDate">[]): { from: string; to: string } | null {
  const dated = actions.filter((a) => a.startDate !== null);
  if (dated.length === 0) return null;
  const from = dated.map((a) => a.startDate as string).sort()[0];
  const to = dated.map((a) => a.endDate ?? (a.startDate as string)).sort().at(-1) as string;
  return { from, to };
}

export function eventRangeText(actions: Pick<ProgrammeAction, "startDate" | "endDate">[]): string {
  const range = eventRange(actions);
  if (!range) return "Dates à confirmer";
  return range.from === range.to ? formatDateLong(range.from) : `du ${formatDateLong(range.from)} au ${formatDateLong(range.to)}`;
}

/** Actions datées regroupées par jour de début, dans l'ordre chronologique. */
export function groupByDay<T extends Pick<ProgrammeAction, "startDate" | "startTime" | "title">>(actions: T[]): { day: string; actions: T[] }[] {
  const days = new Map<string, T[]>();
  const sorted = actions
    .filter((a) => a.startDate !== null)
    .sort((a, b) =>
      (a.startDate as string) !== (b.startDate as string)
        ? (a.startDate as string).localeCompare(b.startDate as string)
        : (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.title.localeCompare(b.title, "fr"),
    );
  for (const action of sorted) {
    const day = action.startDate as string;
    days.set(day, [...(days.get(day) ?? []), action]);
  }
  return [...days.entries()].map(([day, list]) => ({ day, actions: list }));
}

function line(a: ProgrammeAction): string {
  const parts = [a.title];
  if (a.classNames.length > 0) parts.push(a.classNames.join(", "));
  if (a.location) parts.push(a.location);
  if (!a.confirmed) parts.push("sous réserve de validation");
  return parts.join(" — ");
}

/** Programme établi sans IA : reprend ce qui figure au calendrier, sans rien inventer. */
export function renderEventProgramme(eventLabel: string, schoolName: string, actions: ProgrammeAction[]): string {
  const lines: string[] = [schoolName, "", `PROGRAMME — ${eventLabel}`, eventRangeText(actions).replace(/^./, (c) => c.toUpperCase()), ""];
  const days = groupByDay(actions);
  if (actions.length === 0) lines.push("Aucune action n'est encore rattachée à cet événement.");
  for (const { day, actions: list } of days) {
    lines.push(formatDateLong(day).replace(/^./, (c) => c.toUpperCase()));
    for (const a of list) lines.push(`- ${actionSlot(a)} : ${line(a)}`);
    lines.push("");
  }
  const pending = actions.filter((a) => a.startDate === null);
  if (pending.length > 0) {
    lines.push("Date à confirmer");
    for (const a of pending) lines.push(`- ${line(a)}${a.pendingNote ? ` (période envisagée : ${a.pendingNote})` : ""}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/**
 * Données transmises à un fournisseur d'IA pour mettre en forme le programme :
 * uniquement ce que tout membre de l'établissement lit déjà au calendrier, et
 * aucun nom de personne.
 */
export function eventProgrammePayload(eventLabel: string, schoolName: string, actions: ProgrammeAction[]): Record<string, unknown> {
  const item = (a: ProgrammeAction) => ({
    intitule: a.title,
    type_action: a.typeLabel,
    horaire: a.startDate ? actionSlot(a) : "",
    public: a.classNames,
    lieu: a.location ?? "",
    etat: a.confirmed ? "validée" : "sous réserve de validation",
  });
  return {
    etablissement: schoolName,
    evenement: eventLabel,
    dates: eventRangeText(actions),
    jours: groupByDay(actions).map(({ day, actions: list }) => ({ jour: formatDateLong(day), actions: list.map(item) })),
    actions_date_a_confirmer: actions.filter((a) => a.startDate === null).map((a) => ({ ...item(a), periode_envisagee: a.pendingNote })),
  };
}
