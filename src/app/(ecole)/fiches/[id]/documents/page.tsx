import Link from "next/link";
import { deleteAttachmentAction } from "@/app/actions/attachments";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AttachmentUpload } from "@/components/attachment-upload";
import { DocumentComposer } from "@/components/document-composer";
import { FactsPanel } from "@/components/facts-panel";
import { FindingList } from "@/components/findings";
import { Alert, Badge, Card, Empty } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { DOCUMENT_KIND_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { aiConfig } from "@/server/env";
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_BYTES, listAttachments } from "@/server/services/attachments";
import { getDocumentFacts, listDocuments } from "@/server/services/documents";
import { EDITABLE_STATUSES } from "@/server/services/projects";

const ORIGIN_LABELS = { ia: "Proposé par l'agent IA, relu", gabarit: "Généré sans IA", manuel: "Rédigé ou modifié à la main" } as const;

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

export default async function DocumentsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const verification = (await searchParams).verification === "1";
  const { actor, dossier } = await loadDossier(id);
  const { documents, facts, pieces } = await asActor(actor, async (db) => ({
    documents: await listDocuments(db, actor, id),
    facts: await getDocumentFacts(db, actor, id),
    // Les comptes rendus de formation se trouvent dans l'onglet « Bilan ».
    pieces: (await listAttachments(db, actor, id)).filter((p) => p.category === "piece"),
  }));
  const tz = actor.school.timezone;
  const aiEnabled = aiConfig().provider !== "aucun";
  const { core } = dossier.project;
  const archived = core.archivedAt !== null;
  const closed = archived || ["refusee", "annulee"].includes(core.status);
  const canRemovePieces = dossier.access.isTeam && EDITABLE_STATUSES.includes(core.status);
  const flagged = documents.filter((d) => d.findings.length > 0 || d.needsReview);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {verification ? (
          <Card id="verification" title="Vérification du dossier">
            <p className="mb-3 text-sm text-slate-700">
              Contrôle effectué le {formatInstant(new Date(), tz)} : chaque document est comparé à la fiche (dates, horaires, classes, lieu, rendez-vous,
              tarif). Ce contrôle est automatique et sans IA ; il ne remplace pas votre relecture.
            </p>
            {documents.length === 0 ? (
              <Empty>Le dossier ne contient aucun document à comparer à la fiche.</Empty>
            ) : flagged.length === 0 ? (
              <Alert tone="success" title="Aucun écart relevé">
                <p>
                  Les {documents.length > 1 ? `${documents.length} documents concordent` : "informations du document concordent"} avec la fiche sur les points
                  contrôlés.
                </p>
              </Alert>
            ) : (
              <ul className="space-y-4">
                {documents.map((d) => (
                  <li key={d.id}>
                    <p className="mb-1 text-sm font-semibold text-slate-900">
                      <Link href={`/fiches/${id}/documents/${d.id}`} className="link">
                        {d.title}
                      </Link>{" "}
                      {d.findings.length === 0 && !d.needsReview ? (
                        <Badge tone="success" symbol="✓">
                          Concordant
                        </Badge>
                      ) : null}
                      {d.needsReview ? (
                        <Badge tone="warning" symbol="↻">
                          À revérifier
                        </Badge>
                      ) : null}
                    </p>
                    {d.needsReview && d.findings.length === 0 ? (
                      <p className="text-sm text-slate-700">La fiche a changé depuis la dernière relecture ; aucun écart n&apos;a été repéré automatiquement. Relisez puis enregistrez le document.</p>
                    ) : null}
                    <FindingList findings={d.findings} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        <Card
          title="Documents du dossier"
          actions={
            documents.length > 0 ? (
              <Link href={`/fiches/${id}/documents?verification=1#verification`} className="btn-secondary">
                Vérifier le dossier
              </Link>
            ) : null
          }
        >
          {documents.length === 0 ? (
            <Empty>Aucun document n&apos;a encore été intégré à ce dossier.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {documents.map((d) => {
                const contradictions = d.findings.filter((f) => f.level === "contradiction").length;
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <Link href={`/fiches/${id}/documents/${d.id}`} className="link">
                        {d.title}
                      </Link>
                      <p className="text-xs text-slate-600">
                        {DOCUMENT_KIND_LABELS[d.kind]} · version {d.versionNo} · {ORIGIN_LABELS[d.origin]} · modifié le {formatInstant(d.updatedAt, tz)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {contradictions > 0 ? (
                        <Badge tone="danger" symbol="✕">
                          {contradictions} contradiction{contradictions > 1 ? "s" : ""}
                        </Badge>
                      ) : null}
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
                );
              })}
            </ul>
          )}
        </Card>

        {dossier.access.isTeam && !archived ? (
          <Card id="rediger" title="Préparer un document">
            <DocumentComposer projectId={id} projectTitle={core.title} aiEnabled={aiEnabled} />
          </Card>
        ) : null}

        <Card id="pieces" title="Pièces jointes">
          {pieces.length === 0 ? (
            <Empty>Aucune pièce n&apos;est jointe à ce dossier.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {pieces.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <a href={`/api/fiches/${id}/pieces/${p.id}`} className="link" download>
                      {p.label || p.filename}
                    </a>
                    <p className="text-xs text-slate-600">
                      {p.label ? `${p.filename} · ` : ""}
                      {size(p.sizeBytes)} · jointe par {p.uploadedByName} le {formatInstant(p.uploadedAt, tz)}
                    </p>
                  </div>
                  {canRemovePieces ? (
                    <ActionForm action={deleteAttachmentAction} hideSuccess>
                      <input type="hidden" name="projectId" value={id} />
                      <input type="hidden" name="attachmentId" value={p.id} />
                      <SubmitButton className="btn-ghost text-red-800" confirm="Retirer cette pièce du dossier ?">
                        Retirer
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className="hint mt-3">
            Les pièces sont privées : seules les personnes autorisées à ouvrir ce dossier peuvent les télécharger. Elles ne sont jamais transmises à
            l&apos;agent IA.
            {dossier.access.isTeam && !canRemovePieces && pieces.length > 0 ? " Une fois la fiche déposée, une pièce ne peut plus être retirée." : ""}
          </p>
          {dossier.access.isTeam && !closed ? (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <AttachmentUpload projectId={id} maxBytes={ATTACHMENT_MAX_BYTES} extensions={ATTACHMENT_EXTENSIONS} />
            </div>
          ) : null}
        </Card>
      </div>
      <FactsPanel facts={facts} aiEnabled={aiEnabled} />
    </div>
  );
}
