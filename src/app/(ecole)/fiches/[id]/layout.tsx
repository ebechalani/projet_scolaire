import Link from "next/link";
import type { ReactNode } from "react";
import { DossierTabs, OpenMarker } from "@/components/dossier-tabs";
import { Icon } from "@/components/icons";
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
      <p className="no-print mb-4 text-sm">
        <Link href="/fiches" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-brand">
          <Icon name="arrowLeft" className="h-4 w-4" />
          Fiches action
        </Link>
      </p>
      <header className="no-print mb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[1.7rem] font-bold leading-tight tracking-tight text-slate-900">{core.title || "(sans titre)"}</h1>
          <StatusBadge label={displayStatus(core.status, step)} />
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-600">
          <li className="inline-flex items-center gap-1.5">
            <Icon name="file" className="h-4 w-4 text-slate-400" />
            {fiche.actionType ? ACTION_TYPE_LABELS[fiche.actionType] : "Type à préciser"}
          </li>
          {period ? (
            <li className="inline-flex items-center gap-1.5">
              <Icon name="calendar" className="h-4 w-4 text-slate-400" />
              <span>{period}</span>
            </li>
          ) : null}
          {classNames.length > 0 ? (
            <li className="inline-flex items-center gap-1.5">
              <Icon name="users" className="h-4 w-4 text-slate-400" />
              {classNames.join(", ")}
            </li>
          ) : null}
          <li className="inline-flex items-center gap-1.5">
            <Icon name="user" className="h-4 w-4 text-slate-400" />
            organisée par {core.organizerName}
          </li>
        </ul>
        <p className="mt-4 flex items-start gap-3 rounded-xl border border-brand-tint bg-brand-soft px-4 py-3 text-sm text-slate-800">
          <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-white">
            <Icon name="arrowRight" className="h-3.5 w-3.5" />
          </span>
          <span>
            <span className="font-semibold text-slate-900">Prochaine action :</span> {next.action}
            {responsible !== "—" ? (
              <>
                {" "}
                — <span className="font-semibold text-slate-900">qui doit agir :</span> {responsible}
              </>
            ) : null}
          </span>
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
