import { markReadAction } from "@/app/actions/projects";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listNotifications } from "@/server/services/notifications";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requireActor();
  const items = await asActor(actor, (db) => listNotifications(db, actor));
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Notifications internes à l'application. Les relances par e-mail arriveront avec le deuxième lot."
        actions={
          unread > 0 ? (
            <form action={markReadAction}>
              <input type="hidden" name="id" value="toutes" />
              <button type="submit" className="btn-secondary">
                Tout marquer comme lu
              </button>
            </form>
          ) : null
        }
      />
      <Card>
        {items.length === 0 ? (
          <Empty>Aucune notification.</Empty>
        ) : (
          <ul className="divide-y divide-slate-200">
            {items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className={n.readAt ? "text-slate-700" : "font-semibold text-slate-900"}>
                    {n.readAt ? null : <span className="mr-2 rounded bg-brand px-1.5 py-0.5 text-xs font-bold text-white">Nouveau</span>}
                    {n.title}
                  </p>
                  {n.body ? <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{n.body}</p> : null}
                  <p className="mt-1 text-xs text-slate-500">{formatInstant(n.createdAt, actor.school.timezone)}</p>
                </div>
                <form action={markReadAction}>
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="href" value={n.href} />
                  <button type="submit" className="btn-secondary">
                    Ouvrir
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
