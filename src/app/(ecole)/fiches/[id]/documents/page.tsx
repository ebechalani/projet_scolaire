import Link from "next/link";
import { DocumentComposer } from "@/components/document-composer";
import { FactsPanel } from "@/components/facts-panel";
import { Badge, Card, Empty } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { DOCUMENT_KIND_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { aiConfig } from "@/server/env";
import { getDocumentFacts, listDocuments } from "@/server/services/documents";

const ORIGIN_LABELS = { ia: "Proposé par l'agent IA, relu", gabarit: "Généré sans IA", manuel: "Rédigé ou modifié à la main" } as const;

export default async function DocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { documents, facts } = await asActor(actor, async (db) => ({
    documents: await listDocuments(db, actor, id),
    facts: await getDocumentFacts(db, actor, id),
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card title="Documents du dossier">
          {documents.length === 0 ? (
            <Empty>Aucun document n&apos;a encore été intégré à ce dossier.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {documents.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <Link href={`/fiches/${id}/documents/${d.id}`} className="link">
                      {d.title}
                    </Link>
                    <p className="text-xs text-slate-600">
                      {DOCUMENT_KIND_LABELS[d.kind]} · version {d.versionNo} · {ORIGIN_LABELS[d.origin]} · modifié le{" "}
                      {formatInstant(d.updatedAt, actor.school.timezone)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {d.needsReview ? (
                      <Badge tone="warning" symbol="↻">
                        À revérifier
                      </Badge>
                    ) : null}
                    <Badge tone={d.status === "finalise" ? "success" : "neutral"} symbol={d.status === "finalise" ? "✓" : "✎"}>
                      {d.status === "finalise" ? "Finalisé" : "Projet"}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {dossier.access.isTeam ? (
          <Card title="Agent de rédaction">
            <DocumentComposer projectId={id} />
          </Card>
        ) : null}
      </div>
      <FactsPanel facts={facts} aiEnabled={aiConfig().provider !== "aucun"} />
    </div>
  );
}
