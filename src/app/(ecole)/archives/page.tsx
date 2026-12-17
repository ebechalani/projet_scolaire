import Link from "next/link";
import { duplicateProjectAction } from "@/app/actions/archives";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ProjectFiltersForm } from "@/components/project-filters";
import { Alert, Card, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { formatPeriod } from "@/domain/dates";
import { ACTION_TYPE_LABELS, PROJECT_STATUS_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listDirectory } from "@/server/services/members";
import { loadReferentials } from "@/server/services/referentials";
import { activeFilterCount, parseProjectFilters, searchArchives } from "@/server/services/stats";

export const metadata = { title: "Archives" };

const LIMIT = 200;

export default async function ArchivesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const filters = parseProjectFilters(await searchParams);
  const { result, refs, directory } = await asActor(actor, async (db) => ({
    result: await searchArchives(db, actor, filters),
    refs: await loadReferentials(db, actor),
    directory: await listDirectory(db, actor),
  }));
  const active = activeFilterCount(filters);
  const canDuplicate = hasRole(actor, "enseignant");
  const { projects } = result;

  return (
    <>
      <PageHeader
        title="Archives"
        subtitle="Dossiers clos (réalisés, annulés, refusés) et dossiers archivés par année, parmi ceux auxquels vous avez accès. Versions, documents et décisions y restent consultables."
      />
      <Card>
        <ProjectFiltersForm
          action="/archives"
          filters={filters}
          refs={refs}
          teachers={directory.filter((m) => m.roles.includes("enseignant"))}
          statuses={["realisee", "annulee", "refusee"]}
          keywords
          active={active}
        />
      </Card>

      <div className="mt-6 space-y-4">
        {filters.q && result.terms.length === 0 ? (
          <Alert tone="info">
            <p>Les mots-clés doivent compter au moins deux lettres ou chiffres : ils n&apos;ont pas été pris en compte.</p>
          </Alert>
        ) : null}
        {result.truncated ? (
          <Alert tone="warning" title="Résultat partiel">
            <p>Trop de dossiers correspondent : précisez l&apos;année ou les mots-clés.</p>
          </Alert>
        ) : null}
        <Card title={`${projects.length} dossier${projects.length > 1 ? "s" : ""}${active > 0 ? " pour cette recherche" : ""}`}>
          {projects.length === 0 ? (
            <Empty>{active > 0 ? "Aucun dossier clos ou archivé ne correspond à cette recherche." : "Aucun dossier clos ou archivé ne vous est accessible pour le moment."}</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {projects.slice(0, LIMIT).map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link href={`/fiches/${p.id}`} prefetch={false} className="link">
                      {p.title}
                    </Link>
                    <p className="text-xs text-slate-600">
                      {p.yearLabel ?? "Année à préciser"} · {p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "Type à préciser"} ·{" "}
                      {p.startDate ? formatPeriod(p.startDate, p.endDate, null, null) : "date à préciser"}
                    </p>
                    <p className="text-xs text-slate-600">
                      {[p.organizer.name, ...p.coorganizers.map((c) => c.name)].join(", ")}
                      {p.classNames.length > 0 ? ` · ${p.classNames.join(", ")}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge label={PROJECT_STATUS_LABELS[p.status]} />
                    {p.archived ? <span className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">Archivé</span> : null}
                    {p.review ? <span className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">Bilan renseigné</span> : null}
                    {canDuplicate ? (
                      <ActionForm action={duplicateProjectAction}>
                        <input type="hidden" name="projectId" value={p.id} />
                        <SubmitButton className="btn-secondary" confirm={`Créer un nouveau brouillon à partir de « ${p.title} » ?`}>
                          Dupliquer
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {projects.length > LIMIT ? <p className="hint mt-2">Les {LIMIT} premiers dossiers sont affichés : précisez la recherche pour voir les suivants.</p> : null}
        </Card>
        {canDuplicate ? (
          <p className="hint">
            « Dupliquer » crée un brouillon à votre nom avec le contenu de la fiche. Ne sont jamais repris : les visas et décisions, les dates et horaires, les tâches terminées,
            les pièces jointes, les documents, le bilan, le suivi financier, les photos et autres médias.
          </p>
        ) : null}
      </div>
    </>
  );
}
