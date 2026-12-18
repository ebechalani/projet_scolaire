import Link from "next/link";
import type { ReactNode } from "react";
import { DossierTabs, OpenMarker } from "@/components/dossier-tabs";
import { Alert, StatusBadge } from "@/components/ui";
import { formatInstant, formatPeriod } from "@/domain/dates";
import { effectiveEndDate } from "@/domain/fiche";
import { datePendingText } from "@/domain/fiche-lecture";
import { ACTION_TYPE_LABELS } from "@/domain/referentiel";
import { loadDossier } from "@/server/dossier";
import { displayStatus, nextAction } from "@/server/services/projects";

export default async function DossierLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { core, fiche, classNames } = dossier.project;
  const step = dossier.current?.step ?? null;
  const next = nextAction(core.status, core.organizerName, step, fiche.datePending);
  const responsible = step && dossier.current && dossier.current.approvers.length > 0 ? dossier.current.approvers.join(", ") : next.responsible;
  const period = fiche.datePending ? datePendingText(fiche) : formatPeriod(fiche.startDate, effectiveEndDate(fiche), fiche.startTime, fiche.endTime);

  return (
    <>
      {dossier.current?.canDecide && step?.status === "recue" ? <OpenMarker projectId={id} /> : null}
      <p className="no-print mb-3 text-sm">
        <Link href="/fiches" className="link">
          ← Fiches action
        </Link>
      </p>
      <header className="no-print mb-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{core.title || "(sans titre)"}</h1>
          <StatusBadge label={displayStatus(core.status, step)} />
        </div>
        <p className="mt-1 text-sm text-slate-700">
          {fiche.actionType ? ACTION_TYPE_LABELS[fiche.actionType] : "Type à préciser"}
          {period ? ` · ${period}` : ""}
          {classNames.length > 0 ? ` · ${classNames.join(", ")}` : ""} · organisée par {core.organizerName}
        </p>
        <p className="mt-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
          <span className="font-semibold">Prochaine action :</span> {next.action}
          {responsible !== "—" ? (
            <>
              {" "}
              — <span className="font-semibold">qui doit agir :</span> {responsible}
            </>
          ) : null}
        </p>
      </header>
      <DossierTabs
        projectId={id}
        tabs={[
          { slug: "", label: "Synthèse" },
          { slug: "fiche", label: "Fiche" },
          { slug: "budget", label: "Budget" },
          { slug: "validations", label: "Validations" },
          { slug: "documents", label: "Documents" },
          { slug: "taches", label: "Liste de contrôle" },
          { slug: "bilan", label: "Bilan" },
          // Médiathèque et demandes au service communication : réservées à l'équipe du projet.
          ...(dossier.access.isTeam ? [{ slug: "communication", label: "Communication" }] : []),
        ]}
      />
      {core.archivedAt ? (
        <div className="no-print mb-6">
          <Alert tone="neutral" title="Dossier archivé">
            <p>
              Archivé le {formatInstant(core.archivedAt, actor.school.timezone)}. La fiche, ses versions, ses documents et ses décisions restent consultables ; plus rien
              n&apos;y est modifiable.
            </p>
          </Alert>
        </div>
      ) : null}
      {children}
    </>
  );
}
