import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { Alert, Card, Empty, PageHeader, StatusBadge } from "@/components/ui";
import {
  addDays,
  formatDateLong,
  formatMonthYear,
  formatTime,
  isIsoDate,
  JOURS_COURTS,
  monthGrid,
  parseIso,
  startOfWeek,
  todayIn,
} from "@/domain/dates";
import { periodCoversDay, type Period } from "@/domain/periodes";
import { ACTION_TYPE_LABELS, ACTION_TYPES, PERIOD_KIND_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import {
  CALENDAR_KIND_LABELS,
  countViews,
  LIST_VIEW_LABELS,
  listCalendar,
  listProjects,
  type CalendarEvent,
  type CalendarKind,
  type ListView,
} from "@/server/services/projects";
import { listPeriods } from "@/server/services/periods";
import { loadReferentials } from "@/server/services/referentials";
import { countMyTasks } from "@/server/services/tasks";

export const metadata = { title: "Calendrier" };

type View = "mois" | "semaine" | "liste";
const VIEW_LABELS: Record<View, string> = { mois: "Mois", semaine: "Semaine", liste: "Liste" };

/** Seuil indicatif (réglage de l'application, pas une règle officielle). */
const BUSY_THRESHOLD = 3;

const KIND_STYLE: Record<CalendarKind, { symbol: string; className: string; short: string }> = {
  confirme: { symbol: "✓", className: "border-solid border-emerald-300 border-l-emerald-600 bg-emerald-50 text-emerald-950", short: "Confirmé" },
  previsionnel: { symbol: "◔", className: "border-dashed border-blue-400 border-l-blue-600 bg-blue-50 text-blue-950", short: "Prévisionnel" },
  brouillon: { symbol: "✎", className: "border-dotted border-slate-400 border-l-slate-500 bg-white text-slate-800", short: "Brouillon" },
};

function slot(event: CalendarEvent, day: string): string {
  const first = day === event.startDate;
  const last = day === event.endDate;
  if (first && last && event.startTime && event.endTime) return `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`;
  if (first && event.startTime) return `dès ${formatTime(event.startTime)}`;
  if (last && event.endTime && !first) return `jusqu'à ${formatTime(event.endTime)}`;
  return first && last ? "Journée" : "Suite";
}

function EventChip({ event, day, detailed = false }: { event: CalendarEvent; day: string; detailed?: boolean }) {
  const style = KIND_STYLE[event.kind];
  const description = [
    style.short,
    event.actionType ? ACTION_TYPE_LABELS[event.actionType] : null,
    event.eventLabel,
    event.classNames.join(", ") || null,
    event.location,
    event.organizerName,
  ]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      <span className="font-semibold">
        <span aria-hidden="true">{style.symbol} </span>
        <span className="sr-only">{style.short} : </span>
        {slot(event, day)}
      </span>{" "}
      {event.title}
      {detailed ? <span className="mt-0.5 block text-xs opacity-90">{description}</span> : null}
    </>
  );
  const className = `block rounded-md border border-l-[3px] px-2 py-1 text-xs leading-snug ${style.className}`;
  return event.canOpen ? (
    <Link href={`/fiches/${event.id}`} prefetch={false} title={description} className={`${className} transition-shadow hover:shadow-raised`}>
      {body}
    </Link>
  ) : (
    <span title={description} className={className}>
      {body}
    </span>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const today = todayIn(actor.school.timezone);
  const anchor = isIsoDate(get("date")) ? get("date") : today;
  const explicitView = (["mois", "semaine", "liste"] as View[]).find((v) => v === get("vue")) ?? null;
  const view: View = explicitView ?? "mois";
  const filters = { levelId: get("niveau"), classId: get("classe"), actionType: get("type"), kind: get("etat"), eventId: get("evenement") };
  const canCreate = hasRole(actor, "enseignant");

  const anchorDate = parseIso(anchor);
  const year = anchorDate.getUTCFullYear();
  const month = anchorDate.getUTCMonth() + 1;
  const weeks = monthGrid(year, month);
  const weekStart = startOfWeek(anchor);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEnd = addDays(month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`, -1);
  const from = view === "semaine" ? weekDays[0] : weeks[0][0];
  const to = view === "semaine" ? weekDays[6] : weeks[weeks.length - 1][6];

  const data = await asActor(actor, async (db) => ({
    events: await listCalendar(db, actor, from, to, filters),
    counts: await countViews(db, actor),
    refs: await loadReferentials(db, actor),
    toValidate: await listProjects(db, actor, "a-valider"),
    toComplete: await listProjects(db, actor, "a-completer"),
    periods: await listPeriods(db, actor, { from, to }),
    tasks: await countMyTasks(db, actor),
  }));
  const { events, counts, refs, periods, tasks } = data;
  const periodsOn = (day: string) => periods.filter((p) => periodCoversDay(p, day));
  const periodScope = (p: Period) =>
    [
      p.levelIds.length > 0 ? p.levelIds.map((id) => refs.levels.find((l) => l.id === id)?.name ?? "").filter(Boolean).join(", ") : "toute l'école",
      p.actionTypes.length > 0 ? p.actionTypes.map((t) => ACTION_TYPE_LABELS[t]).join(", ") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const periodMark = (p: Period, detailed: boolean) => (
    <span
      key={p.id}
      title={`${PERIOD_KIND_LABELS[p.kind]} — ${periodScope(p)} — ${p.reason}`}
      className={`block rounded px-1.5 py-0.5 text-[11px] font-semibold leading-snug ${p.kind === "bloquee" ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900"}`}
    >
      <span aria-hidden="true">{p.kind === "bloquee" ? "⊘ " : "⚠ "}</span>
      <span className="sr-only">{PERIOD_KIND_LABELS[p.kind]} : </span>
      {p.label}
      {detailed ? <span className="font-normal"> — {PERIOD_KIND_LABELS[p.kind].toLowerCase()}, {periodScope(p)}. {p.reason}</span> : null}
    </span>
  );

  const byDay = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    for (let day = event.startDate < from ? from : event.startDate; day <= event.endDate && day <= to; day = addDays(day, 1)) {
      const list = byDay.get(day) ?? [];
      list.push(event);
      byDay.set(day, list);
    }
  }
  const isBusy = (day: string) => (byDay.get(day)?.length ?? 0) >= BUSY_THRESHOLD;

  const href = (changes: Record<string, string>) => {
    const next = new URLSearchParams();
    const current: Record<string, string> = { vue: explicitView ?? "", date: get("date"), niveau: filters.levelId, classe: filters.classId, type: filters.actionType, etat: filters.kind, evenement: filters.eventId };
    for (const [key, value] of Object.entries({ ...current, ...changes })) if (value) next.set(key, value);
    const query = next.toString();
    return query ? `/accueil?${query}` : "/accueil";
  };
  const previous = view === "semaine" ? addDays(weekStart, -7) : addDays(monthStart, -1).slice(0, 8) + "01";
  const following = view === "semaine" ? addDays(weekStart, 7) : addDays(monthEnd, 1);
  const periodTitle =
    view === "semaine" ? `Semaine du ${formatDateLong(weekDays[0])} au ${formatDateLong(weekDays[6])}` : formatMonthYear(year, month);

  // Sans choix explicite : grille du mois sur grand écran, liste sur petit écran.
  const ON = "bg-white text-slate-900 shadow-xs";
  const OFF = "text-slate-600 hover:text-slate-900";
  const pillClass = (v: View) => {
    if (explicitView) return explicitView === v ? ON : OFF;
    if (v === "mois") return `${OFF} md:bg-white md:text-slate-900 md:shadow-xs`;
    if (v === "liste") return `${ON} md:bg-transparent md:text-slate-600 md:shadow-none`;
    return OFF;
  };
  const COUNTER_ICONS: Record<Exclude<ListView, "toutes">, IconName> = {
    "mes-fiches": "file",
    "a-valider": "inbox",
    "en-cours": "clock",
    "a-completer": "edit",
    validees: "check",
  };
  // Un compteur qui appelle une action de ma part se détache des autres.
  const needsMe = (v: Exclude<ListView, "toutes">) => (v === "a-valider" || v === "a-completer") && counts[v] > 0;
  const hasFilters = Object.values(filters).some(Boolean);

  const agendaDays = (view === "semaine" ? weekDays : weeks.flat().filter((d) => d >= monthStart && d <= monthEnd)).filter((d) => byDay.has(d));
  const urgent = [
    ...data.toValidate.map((p) => ({ ...p, reason: "Dossier reçu, à ouvrir et à examiner" })),
    ...data.toComplete.map((p) => ({ ...p, reason: p.nextAction })),
  ].slice(0, 6);
  const counterViews: Exclude<ListView, "toutes">[] = ["mes-fiches", "a-valider", "en-cours", "a-completer", "validees"];
  const levelName = (id: string) => refs.levels.find((l) => l.id === id)?.name ?? "";
  const schoolEvents = refs.items.filter((i) => i.kind === "evenement" && (i.active || i.id === filters.eventId));

  const agenda = (
    <div className="space-y-4">
      {agendaDays.length === 0 ? (
        <Empty>Aucune action sur cette période avec ces filtres.</Empty>
      ) : (
        agendaDays.map((day) => (
          <section key={day} aria-label={formatDateLong(day)}>
            <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
              <span className="first-letter:uppercase">{formatDateLong(day)}</span>
              {day === today ? <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white">Aujourd&apos;hui</span> : null}
              {isBusy(day) ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-500/40">⚠ Journée chargée</span> : null}
            </h3>
            {periodsOn(day).length > 0 ? <div className="mb-1.5 space-y-1">{periodsOn(day).map((p) => periodMark(p, true))}</div> : null}
            <ul className="space-y-1.5">
              {byDay.get(day)!.map((event) => (
                <li key={event.id}>
                  <EventChip event={event} day={day} detailed />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Calendrier des actions"
        subtitle={`Nous sommes le ${formatDateLong(today)}. Le calendrier montre les actions de l'établissement ; le détail d'un dossier reste réservé aux personnes autorisées.`}
        actions={
          canCreate ? (
            <Link href="/fiches/nouvelle" className="btn-primary">
              Nouvelle fiche action
            </Link>
          ) : null
        }
      />

      <section aria-label="Mes compteurs" className="mb-7 grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {counterViews.map((v) => (
          <Link key={v} href={`/fiches?vue=${v}`} className={`card group flex items-center gap-3.5 p-4 transition-shadow hover:shadow-raised ${needsMe(v) ? "border-amber-300" : ""}`}>
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${needsMe(v) ? "bg-amber-100 text-amber-800" : "bg-brand-soft text-brand"}`}>
              <Icon name={COUNTER_ICONS[v]} />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-2xl font-bold leading-none text-slate-900">{counts[v]}</span>
              <span className="mt-1.5 block text-[13px] leading-snug text-slate-600 group-hover:text-slate-900">{LIST_VIEW_LABELS[v]}</span>
            </span>
          </Link>
        ))}
        <Link href="/taches" className={`card group flex items-center gap-3.5 p-4 transition-shadow hover:shadow-raised ${tasks.late > 0 ? "border-red-300" : ""}`}>
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tasks.late > 0 ? "bg-red-100 text-red-800" : "bg-brand-soft text-brand"}`}>
            <Icon name="checklist" />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-2xl font-bold leading-none text-slate-900">{tasks.open}</span>
            <span className="mt-1.5 block text-[13px] leading-snug text-slate-600 group-hover:text-slate-900">
              Mes tâches{tasks.late > 0 ? <span className="font-semibold text-red-800"> · {tasks.late} en retard</span> : null}
            </span>
          </span>
        </Link>
      </section>

      {urgent.length > 0 ? (
        <div className="mb-6">
          <Card title="Actions attendues de ma part">
            <ul className="divide-y divide-slate-200">
              {urgent.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <Link href={`/fiches/${p.id}`} prefetch={false} className="link">
                      {p.title || "(sans titre)"}
                    </Link>{" "}
                    — {p.reason}
                  </span>
                  <StatusBadge label={p.statusLabel} />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}

      <Card
        title={<span className="inline-block first-letter:uppercase">{periodTitle}</span>}
        actions={
          <div className="flex items-center gap-1.5">
            <Link href={href({ date: previous })} className="btn-secondary px-2.5" aria-label="Période précédente" title="Période précédente">
              <Icon name="arrowLeft" className="h-4 w-4" />
            </Link>
            <Link href={href({ date: "" })} className="btn-secondary">
              Aujourd&apos;hui
            </Link>
            <Link href={href({ date: following })} className="btn-secondary px-2.5" aria-label="Période suivante" title="Période suivante">
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
          </div>
        }
      >
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <nav aria-label="Vue du calendrier" className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">
            {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
              <Link
                key={v}
                href={href({ vue: v })}
                aria-current={explicitView === v ? "page" : undefined}
                className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors ${pillClass(v)}`}
              >
                {VIEW_LABELS[v]}
              </Link>
            ))}
          </nav>
          <form action="/accueil" className="flex flex-wrap items-end gap-2 text-sm [&_.input]:py-1.5 [&_.label]:mb-1 [&_.label]:text-xs [&_.label]:text-slate-600">
            {explicitView ? <input type="hidden" name="vue" value={explicitView} /> : null}
            {get("date") ? <input type="hidden" name="date" value={get("date")} /> : null}
            <label>
              <span className="label">Niveau</span>
              <select name="niveau" defaultValue={filters.levelId} className="input">
                <option value="">Tous</option>
                {refs.levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Classe</span>
              <select name="classe" defaultValue={filters.classId} className="input">
                <option value="">Toutes</option>
                {refs.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {levelName(c.levelId)} — {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Type</span>
              <select name="type" defaultValue={filters.actionType} className="input">
                <option value="">Tous</option>
                {ACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            {schoolEvents.length > 0 ? (
              <label>
                <span className="label">Événement</span>
                <select name="evenement" defaultValue={filters.eventId} className="input">
                  <option value="">Tous</option>
                  {schoolEvents.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              <span className="label">Statut</span>
              <select name="etat" defaultValue={filters.kind} className="input">
                <option value="">Tous</option>
                {(Object.keys(CALENDAR_KIND_LABELS) as CalendarKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_STYLE[k].short}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn-secondary py-1.5">
              Filtrer
            </button>
            {hasFilters ? (
              <Link href={href({ niveau: "", classe: "", type: "", etat: "", evenement: "" })} className="px-1 py-1.5 text-sm font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900">
                Effacer
              </Link>
            ) : null}
          </form>
        </div>

        {view === "liste" ? (
          agenda
        ) : (
          <>
            {/* Sur petit écran, l'agenda remplace la grille tant qu'aucune vue n'est choisie. */}
            <div className={explicitView ? "hidden" : "md:hidden"}>{agenda}</div>
            <div className={explicitView ? "overflow-x-auto" : "hidden md:block"}>
              <table className="w-full min-w-[840px] table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border border-slate-200 text-sm">
                <thead>
                  <tr>
                    {JOURS_COURTS.map((j, i) => (
                      <th key={j} scope="col" className={`border-b border-slate-200 bg-slate-50 px-2.5 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 ${i > 0 ? "border-l" : ""}`}>
                        {j}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(view === "semaine" ? [weekDays] : weeks).map((week, row, rows) => (
                    <tr key={week[0]}>
                      {week.map((day, column) => {
                        const outside = view === "mois" && (day < monthStart || day > monthEnd);
                        const dayEvents = byDay.get(day) ?? [];
                        return (
                          <td
                            key={day}
                            className={`group h-28 border-slate-200 p-1.5 align-top ${column > 0 ? "border-l" : ""} ${row < rows.length - 1 ? "border-b" : ""} ${
                              outside ? "bg-slate-50/80 text-slate-400" : day === today ? "bg-brand-soft" : column >= 5 ? "bg-slate-50/50" : "bg-white"
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between gap-1">
                              <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold ${day === today ? "bg-brand text-white" : ""}`}>
                                <span className="sr-only">{formatDateLong(day)}</span>
                                <span aria-hidden="true">{parseIso(day).getUTCDate()}</span>
                              </span>
                              {canCreate ? (
                                <Link
                                  href={`/fiches/nouvelle?date=${day}`}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-brand hover:text-white focus-visible:text-brand group-hover:text-slate-500"
                                  title={`Nouvelle fiche action le ${formatDateLong(day)}`}
                                  aria-label={`Nouvelle fiche action le ${formatDateLong(day)}`}
                                >
                                  <Icon name="plus" className="h-3.5 w-3.5" />
                                </Link>
                              ) : null}
                            </div>
                            {periodsOn(day).length > 0 ? <div className="mb-1 space-y-0.5">{periodsOn(day).map((p) => periodMark(p, false))}</div> : null}
                            {isBusy(day) ? <p className="mb-1 text-[11px] font-semibold text-amber-800">⚠ Journée chargée</p> : null}
                            <ul className="space-y-1">
                              {dayEvents.map((event) => (
                                <li key={event.id}>
                                  <EventChip event={event} day={day} detailed={view === "semaine"} />
                                </li>
                              ))}
                            </ul>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span className="eyebrow">Légende</span>
          {(Object.keys(KIND_STYLE) as CalendarKind[]).map((k) => (
            <span key={k} className={`rounded-md border border-l-[3px] px-2 py-0.5 ${KIND_STYLE[k].className}`}>
              <span aria-hidden="true">{KIND_STYLE[k].symbol} </span>
              {CALENDAR_KIND_LABELS[k]}
            </span>
          ))}
          <span className="rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">⚠ Période sensible : alerte au dépôt</span>
          <span className="rounded-md bg-red-100 px-2 py-0.5 font-semibold text-red-900">⊘ Période bloquée : dépôt empêché sauf dérogation</span>
          <span>⚠ Journée chargée : au moins {BUSY_THRESHOLD} actions le même jour (repère indicatif).</span>
        </div>
      </Card>

      {!canCreate && urgent.length === 0 && events.length === 0 ? (
        <div className="mt-6">
          <Alert tone="neutral" title="Rien à signaler">
            <p>Aucune action n&apos;est attendue de votre part pour le moment.</p>
          </Alert>
        </div>
      ) : null}
    </>
  );
}
