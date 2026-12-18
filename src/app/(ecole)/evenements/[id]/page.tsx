import Link from "next/link";
import { notFound } from "next/navigation";
import { EventProgramme } from "@/components/event-programme";
import { Card, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { formatDateLong } from "@/domain/dates";
import { actionSlot, eventRangeText, groupByDay } from "@/domain/evenements";
import { ACTION_TYPE_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { aiConfig } from "@/server/env";
import { AppError } from "@/server/errors";
import { getEvent } from "@/server/services/events";
import type { EventAction } from "@/server/services/projects";

export const metadata = { title: "Événement" };

function ActionLine({ action, slot }: { action: EventAction; slot: string }) {
  const details = [action.actionType ? ACTION_TYPE_LABELS[action.actionType] : null, action.classNames.join(", ") || null, action.location, action.organizerName]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
      <div>
        <p>
          <span className="font-semibold text-slate-900">{slot}</span>{" "}
          {action.canOpen ? (
            <Link href={`/fiches/${action.id}`} prefetch={false} className="link">
              {action.title}
            </Link>
          ) : (
            <span className="text-slate-900">{action.title}</span>
          )}
        </p>
        {details ? <p className="text-slate-600">{details}</p> : null}
      </div>
      <StatusBadge label={action.statusLabel} />
    </li>
  );
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const data = await asActor(actor, (db) => getEvent(db, actor, id)).catch((error) => {
    if (error instanceof AppError && error.code === "introuvable") return null;
    throw error;
  });
  if (!data) notFound();
  const { event, actions } = data;
  const days = groupByDay(actions);
  const pending = actions.filter((a) => a.startDate === null);

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href="/evenements" className="link">
          ← Événements
        </Link>
      </p>
      <PageHeader
        title={event.label}
        subtitle={
          <>
            <span className="first-letter:uppercase">{eventRangeText(actions)}</span>
            {event.description ? ` — ${event.description}` : ""}
          </>
        }
        actions={
          hasRole(actor, "enseignant") && event.active ? (
            <Link href={`/fiches/nouvelle?evenement=${event.id}`} className="btn-primary">
              Nouvelle fiche action
            </Link>
          ) : null
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={`Actions rattachées (${actions.length})`}>
            {actions.length === 0 ? (
              <Empty>
                Aucune action n&apos;est encore rattachée à cet événement. Dans la fiche action, rubrique « Identification », choisissez-le à la question « Cette
                action fait-elle partie d&apos;un événement de l&apos;établissement ? ».
              </Empty>
            ) : (
              <div className="space-y-4">
                {days.map(({ day, actions: list }) => (
                  <section key={day} aria-label={formatDateLong(day)}>
                    <h3 className="text-sm font-semibold text-slate-900 first-letter:uppercase">{formatDateLong(day)}</h3>
                    <ul className="divide-y divide-slate-200">
                      {list.map((action) => (
                        <ActionLine key={action.id} action={action} slot={actionSlot(action)} />
                      ))}
                    </ul>
                  </section>
                ))}
                {pending.length > 0 ? (
                  <section aria-label="Date à confirmer">
                    <h3 className="text-sm font-semibold text-slate-900">Date à confirmer</h3>
                    <ul className="divide-y divide-slate-200">
                      {pending.map((action) => (
                        <ActionLine key={action.id} action={action} slot={action.pendingNote ? `Période envisagée : ${action.pendingNote} —` : "À dater —"} />
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            )}
            <p className="hint mt-3">
              Comme au calendrier, vous voyez ici l&apos;intitulé, le créneau, les classes et le lieu de chaque action ; le dossier complet reste réservé aux personnes
              autorisées. Un brouillon n&apos;apparaît que pour son équipe.
            </p>
          </Card>
        </div>
        <div>
          <Card title="Programme de l'événement">
            <EventProgramme eventId={event.id} aiEnabled={aiConfig().provider !== "aucun"} />
          </Card>
        </div>
      </div>
    </>
  );
}
