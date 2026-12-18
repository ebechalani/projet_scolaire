import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { logoutAction } from "@/app/actions/auth";
import { DevBanner } from "@/components/public-shell";
import { ROLE_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { getSession, requireActor } from "@/server/auth/session";
import { canViewCommunication, countPendingRequests } from "@/server/services/communication";
import { countUnread } from "@/server/services/notifications";
import { countMyTasks } from "@/server/services/tasks";
import { canViewVieScolaire, countPendingDisruptions } from "@/server/services/vie-scolaire";

export default async function SchoolLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  const session = await getSession();
  const vieScolaire = canViewVieScolaire(actor);
  const communication = canViewCommunication(actor);
  const { unread, tasks, disruptions, requests } = await asActor(actor, async (db) => ({
    unread: await countUnread(db, actor),
    tasks: await countMyTasks(db, actor),
    disruptions: vieScolaire ? await countPendingDisruptions(db, actor) : 0,
    requests: communication ? await countPendingRequests(db, actor) : 0,
  }));
  const several = (session?.memberships.length ?? 0) > 1;
  const links = [
    { href: "/accueil", label: "Calendrier" },
    { href: "/fiches", label: "Fiches action" },
    { href: "/evenements", label: "Événements" },
    { href: "/taches", label: tasks.open > 0 ? `Mes tâches (${tasks.open})` : "Mes tâches" },
    ...(vieScolaire ? [{ href: "/vie-scolaire", label: disruptions > 0 ? `Vie scolaire (${disruptions})` : "Vie scolaire" }] : []),
    ...(communication ? [{ href: "/communication", label: requests > 0 ? `Communication (${requests})` : "Communication" }] : []),
    { href: "/mediatheque", label: "Médiathèque" },
    { href: "/statistiques", label: "Statistiques" },
    { href: "/archives", label: "Archives" },
    { href: "/notifications", label: unread > 0 ? `Notifications (${unread})` : "Notifications" },
    ...(hasRole(actor, "admin") ? [{ href: "/parametres", label: "Paramètres" }] : []),
  ];

  return (
    <div className="min-h-screen" style={{ "--brand": actor.school.brandColor } as CSSProperties}>
      <DevBanner />
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/accueil" className="flex items-center gap-3">
            {actor.school.hasLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/api/logo" alt="" className="h-9 w-auto max-w-[8rem] object-contain" />
            ) : (
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-md bg-brand text-sm font-bold text-white">
                {actor.school.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="text-base font-bold text-slate-900">{actor.school.name}</span>
          </Link>
          <nav aria-label="Navigation principale" className="flex flex-wrap items-center gap-1 text-sm">
            {links.map((link) => (
              <Link key={link.href} href={link.href} className="btn-ghost">
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div className="text-right leading-tight">
              <p className="font-semibold text-slate-900">{actor.displayName}</p>
              <p className="text-xs text-slate-600">{actor.roles.map((r) => ROLE_LABELS[r]).join(" · ")}</p>
            </div>
            {several || session?.identity.platformAdmin ? (
              <Link href="/espaces" className="btn-secondary">
                Changer d&apos;espace
              </Link>
            ) : null}
            <form action={logoutAction}>
              <button type="submit" className="btn-secondary">
                Se déconnecter
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
