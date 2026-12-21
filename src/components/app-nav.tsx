"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction } from "@/app/actions/auth";
import { Icon, type IconName } from "@/components/icons";

export type NavLink = { href: string; label: string; icon: IconName; count?: number; alert?: boolean };
export type NavGroup = { title: string | null; links: NavLink[] };

/**
 * Menu de l'espace d'un établissement : colonne fixe sur grand écran, bandeau
 * repliable sur téléphone. Un seul jeu de liens, quel que soit l'affichage.
 */
export function AppNav({
  school,
  user,
  groups,
  canSwitch,
}: {
  school: { name: string; hasLogo: boolean };
  user: { name: string; roles: string };
  groups: NavGroup[];
  canSwitch: boolean;
}) {
  const pathname = usePathname();
  // Le menu se referme dès que l'on change de page.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className="no-print bg-sidebar text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
      <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-5 lg:pb-4 lg:pt-6">
        <Link href="/accueil" className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-white">
          {school.hasLogo ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/api/logo" alt="" className="max-h-full max-w-full object-contain" />
            </span>
          ) : (
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15 font-display text-base font-bold text-white ring-1 ring-inset ring-white/20">
              {school.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate font-display text-[15px] font-bold leading-tight text-white">{school.name}</span>
            <span className="block text-xs text-white/60">Projets scolaires</span>
          </span>
        </Link>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-white lg:hidden"
          aria-expanded={open}
          aria-controls="menu-principal"
          onClick={() => setOpenOn(open ? null : pathname)}
        >
          <Icon name={open ? "close" : "menu"} />
          Menu
        </button>
      </div>

      <div id="menu-principal" className={`${open ? "block" : "hidden"} border-t border-sidebar-line lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:border-t-0`}>
        <nav aria-label="Navigation principale" className="px-3 py-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:py-2">
          {groups.map((group, index) => (
            <div key={group.title ?? index} className={index > 0 ? "mt-5" : ""}>
              {group.title ? <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/45">{group.title}</p> : null}
              <ul className="space-y-0.5">
                {group.links.map((link) => {
                  const active = isActive(link.href);
                  const label = link.count ? `${link.label} (${link.count})` : link.label;
                  return (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        aria-label={label}
                        aria-current={active ? "page" : undefined}
                        className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-white ${
                          active ? "bg-white/12 text-white" : "text-white/75 hover:bg-white/8 hover:text-white"
                        }`}
                      >
                        {active ? <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-sidebar-accent" /> : null}
                        <Icon name={link.icon} className={`h-[18px] w-[18px] ${active ? "text-white" : "text-white/60 group-hover:text-white"}`} />
                        <span className="min-w-0 flex-1 truncate">{link.label}</span>
                        {link.count ? (
                          <span
                            aria-hidden="true"
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold leading-none ${link.alert ? "bg-amber-300 text-amber-950" : "bg-white/15 text-white"}`}
                          >
                            {link.count}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-line px-4 py-4">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/12 text-sm font-semibold text-white">
              {initials(user.name)}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs text-white/60" title={user.roles}>
                {user.roles}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/espaces"
              className="inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/10 focus-visible:outline-white"
            >
              <Icon name={canSwitch ? "swap" : "user"} className="h-4 w-4" />
              {canSwitch ? "Changer d'espace" : "Mon accès"}
            </Link>
            <form action={logoutAction} className="flex-1">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/10 focus-visible:outline-white"
              >
                <Icon name="logout" className="h-4 w-4" />
                Se déconnecter
              </button>
            </form>
          </div>
        </div>
      </div>
    </aside>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}
