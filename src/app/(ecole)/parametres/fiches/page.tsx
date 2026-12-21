import Link from "next/link";
import { deleteProjectAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Card, Empty, StatusBadge } from "@/components/ui";
import { formatDateShort, formatInstant } from "@/domain/dates";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listDeletableProjects, listDeletions } from "@/server/services/project-deletion";

export const metadata = { title: "Suppression de fiches" };

export default async function DeleteProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireAdmin();
  const params = await searchParams;
  const search = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const { projects, deletions } = await asActor(actor, async (db) => ({
    projects: await listDeletableProjects(db, actor, search),
    deletions: await listDeletions(db, actor),
  }));
  const tz = actor.school.timezone;

  return (
    <div className="space-y-6">
      <Alert tone="warning" title="Suppression définitive">
        <p>
          Supprimer une fiche efface tout son dossier : versions, visas, budget, pièces, documents, tâches, bilan et médias. Rien ne peut être
          récupéré ensuite. Pour une action qui n&apos;aura pas lieu, l&apos;équipe dispose de « Annuler l&apos;action », qui en garde la trace.
        </p>
        <p className="mt-1">
          Cette liste montre seulement de quoi reconnaître une fiche (intitulé, organisateur, statut, date) : elle n&apos;ouvre pas le contenu
          des dossiers.
        </p>
      </Alert>

      <Card
        title={`Fiches de l'établissement (${projects.length})`}
        actions={
          <form action="/parametres/fiches" className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="q">
              Rechercher un intitulé ou un organisateur
            </label>
            <input id="q" name="q" defaultValue={search} placeholder="Intitulé ou organisateur" className="input w-56" />
            <button type="submit" className="btn-secondary">
              Rechercher
            </button>
          </form>
        }
      >
        {projects.length === 0 ? (
          <Empty>{search ? "Aucune fiche ne correspond à cette recherche." : "Aucune fiche dans cet établissement."}</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {projects.map((p) => (
              <li key={p.id} className="py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{p.title || "(sans titre)"}</p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {p.organizerName} · {p.startDate ? formatDateShort(p.startDate) : "date à préciser"} · modifiée le {formatInstant(p.updatedAt, tz)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge label={p.statusLabel} />
                    {!p.deposited ? <Badge>Jamais déposée</Badge> : null}
                    {p.archived ? <Badge>Archivée</Badge> : null}
                  </div>
                </div>
                <details className="mt-2">
                  <summary className="text-sm font-medium text-red-800">Supprimer cette fiche</summary>
                  <ActionForm action={deleteProjectAction} className="mt-2 max-w-xl space-y-2">
                    <input type="hidden" name="projectId" value={p.id} />
                    <label className="block">
                      <span className="label">Motif de la suppression</span>
                      <textarea name="reason" rows={2} className="input" required minLength={5} maxLength={500} aria-label={`Motif de la suppression de « ${p.title || "sans titre"} »`} />
                      <span className="hint">Consigné au journal de l&apos;établissement et transmis à l&apos;organisateur.</span>
                    </label>
                    <SubmitButton className="btn-danger" confirm={`Supprimer définitivement « ${p.title || "sans titre"} » et tout son dossier ? Cette opération est irréversible.`}>
                      Supprimer définitivement
                    </SubmitButton>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        )}
        {projects.length === 300 ? <p className="hint mt-3">Seules les 300 fiches modifiées le plus récemment sont listées : précisez la recherche.</p> : null}
      </Card>

      <Card title="Suppressions consignées au journal">
        {deletions.length === 0 ? (
          <p className="text-sm text-slate-600">Aucune fiche n&apos;a été supprimée par l&apos;administration.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {deletions.map((d, i) => (
              <li key={i} className="py-2.5">
                <p className="font-medium text-slate-900">
                  {d.title || "(sans titre)"} <span className="font-normal text-slate-600">— {d.status}, organisée par {d.organizerName}</span>
                </p>
                <p className="text-xs text-slate-600">
                  Supprimée le {formatInstant(d.at, tz)} par {d.by}. Motif : {d.reason}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="hint mt-3">
          Un brouillon jamais déposé que son organisateur supprime lui-même depuis sa <Link href="/fiches?vue=mes-fiches" className="link">liste de fiches</Link> n&apos;est pas consigné ici.
        </p>
      </Card>
    </div>
  );
}
