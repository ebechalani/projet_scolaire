import type { ReactNode } from "react";
import { SettingsNav } from "@/components/settings-nav";
import { Alert, PageHeader } from "@/components/ui";
import { hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";

export const metadata = { title: "Paramètres" };

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  if (!hasRole(actor, "admin")) {
    return (
      <>
        <PageHeader title="Paramètres" />
        <Alert tone="warning" title="Accès réservé">
          <p>Le paramétrage de l&apos;établissement est réservé à l&apos;administrateur local.</p>
        </Alert>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Paramètres" subtitle={`Paramétrage de ${actor.school.name}. Ces réglages ne concernent que cet établissement.`} />
      <SettingsNav />
      {children}
    </>
  );
}
