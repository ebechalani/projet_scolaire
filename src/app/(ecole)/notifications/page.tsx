import { emailPreferenceAction } from "@/app/actions/emails";
import { markReadAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { getMyEmailPreference } from "@/server/services/emails";
import { listNotifications } from "@/server/services/notifications";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requireActor();
  const { items, email } = await asActor(actor, async (db) => ({
    items: await listNotifications(db, actor),
    email: await getMyEmailPreference(db, actor),
  }));
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Ce qui vous concerne : dépôts, demandes de compléments, décisions, tâches confiées et retards."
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
      <div className="mt-6">
        <Card title="Recevoir aussi ces notifications par e-mail">
          {email.schoolEnabled ? (
            <p className="mb-3 text-sm text-slate-700">
              {email.wanted
                ? "Chaque notification vous est aussi envoyée par e-mail, une seule fois, avec un lien vers l'application."
                : "Vous avez choisi de ne pas recevoir d'e-mail : vos notifications restent disponibles ici."}
            </p>
          ) : (
            <p className="mb-3 text-sm text-slate-700">
              L&apos;établissement n&apos;a pas activé l&apos;envoi par e-mail : les notifications sont disponibles ici uniquement. Votre choix
              ci-dessous s&apos;appliquera si l&apos;envoi est activé.
            </p>
          )}
          <ActionForm action={emailPreferenceAction}>
            <input type="hidden" name="wanted" value={email.wanted ? "non" : "oui"} />
            <SubmitButton className="btn-secondary">{email.wanted ? "Ne plus recevoir d'e-mail" : "Recevoir les notifications par e-mail"}</SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
