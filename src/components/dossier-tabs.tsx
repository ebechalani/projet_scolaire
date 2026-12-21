"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { openStepAction } from "@/app/actions/projects";

export function DossierTabs({ projectId, tabs }: { projectId: string; tabs: { slug: string; label: string }[] }) {
  const pathname = usePathname();
  const base = `/fiches/${projectId}`;
  return (
    <nav aria-label="Rubriques du dossier" className="no-print -mx-1 mb-7 flex gap-1 overflow-x-auto border-b border-slate-200 px-1">
      {tabs.map((tab) => {
        const href = tab.slug ? `${base}/${tab.slug}` : base;
        const active = tab.slug ? pathname.startsWith(href) : pathname === base || pathname.startsWith(`${base}/versions`);
        return (
          <Link
            key={tab.slug}
            href={href}
            prefetch={false}
            aria-current={active ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-3 pt-2 text-sm font-semibold transition-colors ${
              active ? "border-brand text-brand-ink" : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Signale au serveur que la personne habilitée a réellement ouvert le dossier.
 * Fait depuis le navigateur pour qu'un simple préchargement de lien ne compte pas.
 */
export function OpenMarker({ projectId }: { projectId: string }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    openStepAction(projectId).then((opened) => {
      if (opened) router.refresh();
    });
  }, [projectId, router]);
  return null;
}
