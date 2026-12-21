import type { CSSProperties, ReactNode } from "react";
import { AppNav, type NavGroup } from "@/components/app-nav";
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
  const groups: NavGroup[] = [
    {
      title: null,
      links: [
        { href: "/accueil", label: "Calendrier", icon: "calendar" },
        { href: "/fiches", label: "Fiches action", icon: "file" },
        { href: "/evenements", label: "Événements", icon: "flag" },
        { href: "/taches", label: "Mes tâches", icon: "checklist", count: tasks.open, alert: tasks.late > 0 },
      ],
    },
    {
      title: "Suivi",
      links: [
        ...(vieScolaire ? [{ href: "/vie-scolaire", label: "Vie scolaire", icon: "users" as const, count: disruptions }] : []),
        ...(communication ? [{ href: "/communication", label: "Communication", icon: "megaphone" as const, count: requests }] : []),
        { href: "/mediatheque", label: "Médiathèque", icon: "image" },
        { href: "/statistiques", label: "Statistiques", icon: "chart" },
        { href: "/archives", label: "Archives", icon: "archive" },
      ],
    },
    {
      title: "Mon espace",
      links: [
        { href: "/notifications", label: "Notifications", icon: "bell", count: unread },
        ...(hasRole(actor, "admin") ? [{ href: "/parametres", label: "Paramètres", icon: "settings" as const }] : []),
      ],
    },
  ];

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] print:block" style={{ "--brand": actor.school.brandColor } as CSSProperties}>
      <div className="lg:col-span-2">
        <DevBanner />
      </div>
      <AppNav
        school={{ name: actor.school.name, hasLogo: actor.school.hasLogo }}
        user={{ name: actor.displayName, roles: actor.roles.map((r) => ROLE_LABELS[r]).join(" · ") }}
        groups={groups}
        canSwitch={several || Boolean(session?.identity.platformAdmin)}
      />
      <main className="mx-auto w-full max-w-[84rem] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</main>
    </div>
  );
}
