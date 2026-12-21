import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/actions/auth";
import type { SessionInfo } from "@/server/auth/identity";
import { devLoginEnabled } from "@/server/env";

export function DevBanner() {
  if (!devLoginEnabled()) return null;
  return (
    <div className="no-print border-b border-amber-400 bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-950">
      Environnement de test local — identités fictives, aucune donnée réelle. Ce mode est impossible à activer en production.
    </div>
  );
}

export function PublicShell({ session, children, wide = false }: { session: SessionInfo | null; children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen">
      <DevBanner />
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-display text-lg font-bold text-slate-900">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
              PS
            </span>
            Projets scolaires
          </Link>
          {session ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span className="font-medium text-slate-700">{session.identity.displayName}</span>
              <Link href="/espaces" className="link">
                Mon accès
              </Link>
              {session.identity.platformAdmin ? (
                <Link href="/plateforme" className="link">
                  Plateforme
                </Link>
              ) : null}
              <form action={logoutAction}>
                <button className="btn-secondary" type="submit">
                  Se déconnecter
                </button>
              </form>
            </div>
          ) : null}
        </div>
      </header>
      <main className={`mx-auto px-4 py-8 sm:px-6 sm:py-10 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</main>
    </div>
  );
}
