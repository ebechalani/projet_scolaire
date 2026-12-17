import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteDocumentAction, documentStatusAction, saveDocumentAction } from "@/app/actions/documents";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DocumentEditor } from "@/components/document-editor";
import { FactsPanel } from "@/components/facts-panel";
import { FindingAlert } from "@/components/findings";
import { Alert, Badge, Card } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { DOCUMENT_KIND_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { aiConfig } from "@/server/env";
import { AppError } from "@/server/errors";
import { getDocument, getDocumentFacts } from "@/server/services/documents";

export default async function DocumentPage({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const { actor, dossier } = await loadDossier(id);
  const data = await asActor(actor, async (db) => {
    try {
      return { document: await getDocument(db, actor, id, docId), facts: await getDocumentFacts(db, actor, id) };
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  });
  if (!data) notFound();
  const { document, facts } = data;
  const canEdit = dossier.access.isTeam && dossier.project.core.archivedAt === null;
  const aiEnabled = aiConfig().provider !== "aucun";
  const exportBase = `/api/fiches/${id}/documents/${docId}/export`;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <p className="text-sm">
          <Link href={`/fiches/${id}/documents`} className="link">
            ← Documents du dossier
          </Link>
        </p>
        {document.needsReview ? (
          <Alert tone="warning" title="À revérifier">
            <p>
              La fiche a changé depuis la dernière relecture de ce document. Comparez le texte avec les informations ci-contre, corrigez-le si besoin,
              puis enregistrez pour confirmer votre relecture. Vos corrections ne sont jamais écrasées.
            </p>
          </Alert>
        ) : null}
        <FindingAlert findings={document.findings} />
        <Card
          title={document.title}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={document.status === "finalise" ? "success" : "neutral"} symbol={document.status === "finalise" ? "✓" : "✎"}>
                {document.status === "finalise" ? "Finalisé" : "Projet"}
              </Badge>
              <a href={`${exportBase}?format=docx`} className="btn-secondary" download>
                Exporter en Word
              </a>
              <a href={`${exportBase}?format=pdf`} className="btn-secondary" download>
                Exporter en PDF
              </a>
              <Link href={`/fiches/${id}/documents/${docId}/impression`} className="btn-secondary">
                Imprimer
              </Link>
            </div>
          }
        >
          <p className="mb-3 text-xs text-slate-600">
            {DOCUMENT_KIND_LABELS[document.kind]} · version {document.versionNo} · créé par {document.createdByName} · modifié le {formatInstant(document.updatedAt, actor.school.timezone)}
            {document.origin === "gabarit" ? " · généré sans IA" : document.origin === "ia" ? ` · proposé par l'agent IA${document.aiModel ? ` (${document.aiModel})` : ""}` : ""}
          </p>
          {canEdit ? (
            <ActionForm action={saveDocumentAction} className="space-y-3">
              <input type="hidden" name="projectId" value={id} />
              <input type="hidden" name="documentId" value={docId} />
              <input type="hidden" name="kind" value={document.kind} />
              <DocumentEditor
                key={`${document.versionNo}`}
                projectId={id}
                initialTitle={document.title}
                initialContent={document.content}
                aiEnabled={aiEnabled}
              />
              <SubmitButton>{document.needsReview ? "Enregistrer et confirmer la relecture" : "Enregistrer"}</SubmitButton>
            </ActionForm>
          ) : (
            <div className="whitespace-pre-line text-sm text-slate-900">{document.content}</div>
          )}
        </Card>
        {canEdit ? (
          <Card title="État du document">
            <div className="flex flex-wrap items-start gap-6">
              <ActionForm action={documentStatusAction}>
                <input type="hidden" name="projectId" value={id} />
                <input type="hidden" name="documentId" value={docId} />
                <input type="hidden" name="status" value={document.status === "finalise" ? "brouillon" : "finalise"} />
                <SubmitButton className="btn-secondary">{document.status === "finalise" ? "Repasser à l'état de projet" : "Marquer comme finalisé"}</SubmitButton>
                <p className="hint">Un document non finalisé s&apos;imprime et s&apos;exporte avec la mention « Projet ».</p>
              </ActionForm>
              <ActionForm action={deleteDocumentAction}>
                <input type="hidden" name="projectId" value={id} />
                <input type="hidden" name="documentId" value={docId} />
                <SubmitButton className="btn-danger" confirm="Supprimer définitivement ce document ?">
                  Supprimer le document
                </SubmitButton>
              </ActionForm>
            </div>
          </Card>
        ) : null}
      </div>
      <FactsPanel facts={facts} aiEnabled={aiEnabled} />
    </div>
  );
}
