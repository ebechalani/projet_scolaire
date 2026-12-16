import Link from "next/link";
import { notFound } from "next/navigation";
import { FicheView } from "@/components/fiche-view";
import { Alert } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { AppError } from "@/server/errors";
import { loadFicheContext } from "@/server/fiche-labels";
import { getVersionSnapshot } from "@/server/services/workflow";

export default async function VersionPage({ params }: { params: Promise<{ id: string; no: string }> }) {
  const { id, no } = await params;
  const versionNo = Number(no);
  if (!Number.isInteger(versionNo) || versionNo < 1) notFound();
  const { actor, dossier } = await loadDossier(id);
  const data = await asActor(actor, async (db) => {
    try {
      return { version: await getVersionSnapshot(db, actor, id, versionNo), context: await loadFicheContext(db, actor) };
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  });
  if (!data) notFound();
  const { snapshot, submittedAt } = data.version;

  return (
    <div className="space-y-4">
      <Alert tone="neutral" title={`Version ${versionNo} — contenu figé au dépôt`}>
        <p>
          Déposée le {formatInstant(submittedAt, actor.school.timezone)}. Les visas de cette version portent sur ce contenu, tel qu&apos;il est affiché
          ici.{" "}
          {versionNo !== dossier.project.core.currentVersion || dossier.access.canEdit ? (
            <Link href={`/fiches/${id}/fiche`} className="link">
              Voir la fiche actuelle
            </Link>
          ) : null}
        </p>
      </Alert>
      <FicheView fiche={snapshot.fiche} budget={snapshot.budget} labels={{ names: data.context.names, organizerName: snapshot.labels.organizer }} />
    </div>
  );
}
