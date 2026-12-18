import Link from "next/link";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatDateLong } from "@/domain/dates";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listEvents } from "@/server/services/events";

export const metadata = { title: "Événements" };

export default async function EventsPage() {
  const actor = await requireActor();
  const events = await asActor(actor, (db) => listEvents(db, actor));
  const admin = hasRole(actor, "admin");

  return (
    <>
      <PageHeader
        title="Événements de l'établissement"
        subtitle="Semaines thématiques, journées et temps forts de l'année. Chaque fiche action peut être rattachée à un événement : son programme rassemble alors toutes les actions concernées."
        actions={
          admin ? (
            <Link href="/parametres/listes" className="btn-secondary">
              Gérer la liste des événements
            </Link>
          ) : null
        }
      />
      <Card>
        {events.length === 0 ? (
          <Empty>
            Aucun événement n&apos;est paramétré.
            {admin
              ? " Ajoutez-les dans « Paramètres → Listes de référence → Événements de l'établissement »."
              : " L'administrateur local les saisit en début d'année."}
          </Empty>
        ) : (
          <ul className="divide-y divide-slate-200">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <Link href={`/evenements/${event.id}`} className="link text-base font-semibold">
                    {event.label}
                  </Link>
                  {!event.active ? <span className="ml-2 rounded border border-slate-300 px-1.5 py-0.5 text-xs text-slate-700">Désactivé</span> : null}
                  {event.description ? <p className="text-sm text-slate-700">{event.description}</p> : null}
                  <p className="text-sm text-slate-600">
                    {event.from && event.to
                      ? event.from === event.to
                        ? `Le ${formatDateLong(event.from)}`
                        : `Du ${formatDateLong(event.from)} au ${formatDateLong(event.to)}`
                      : "Dates à confirmer"}
                  </p>
                </div>
                <p className="text-sm text-slate-800">
                  <strong>{event.actionCount}</strong> action{event.actionCount > 1 ? "s" : ""}
                  {event.pendingCount > 0 ? ` · ${event.pendingCount} à dater` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
