import { deleteAttachmentAction } from "@/app/actions/attachments";
import { saveReviewAction } from "@/app/actions/bilan";
import { realizeAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AttachmentUpload } from "@/components/attachment-upload";
import { Alert, Card, DefinitionList, Empty, Field } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { FORMATION_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_BYTES } from "@/server/services/attachments";
import { getReview } from "@/server/services/reviews";

export const metadata = { title: "Bilan" };

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

export default async function BilanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { core, fiche } = dossier.project;
  const { access } = dossier;
  const tz = actor.school.timezone;
  const view = await asActor(actor, (db) => getReview(db, actor, id));
  const { review } = view;

  if (!view.open) {
    return (
      <Card title="Bilan de l'action">
        {core.status === "validee" ? (
          <>
            <p className="text-sm text-slate-700">
              Le bilan se renseigne après l&apos;action, une fois sa réalisation confirmée. Il est court et facultatif : rien n&apos;oblige à le remplir pour clore le
              dossier.
            </p>
            {access.isTeam && core.archivedAt === null ? (
              <ActionForm action={realizeAction} className="mt-4">
                <input type="hidden" name="projectId" value={id} />
                <SubmitButton confirm="Confirmer que l'action a bien eu lieu ?">Confirmer la réalisation</SubmitButton>
              </ActionForm>
            ) : null}
          </>
        ) : core.status === "annulee" || core.status === "refusee" ? (
          <Empty>Cette action n&apos;a pas eu lieu : il n&apos;y a pas de bilan à renseigner.</Empty>
        ) : (
          <Empty>Le bilan s&apos;ouvrira après la validation de la fiche, une fois la réalisation de l&apos;action confirmée.</Empty>
        )}
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {view.canEdit ? (
          <Card title="Bilan de l'action">
            <p className="mb-4 text-sm text-slate-700">
              Quelques lignes suffisent. Toutes les rubriques sont facultatives et le dossier reste clos que le bilan soit rempli ou non.
            </p>
            <ActionForm action={saveReviewAction} className="space-y-4">
              <input type="hidden" name="projectId" value={id} />
              <Field
                label="Nombre d'élèves ayant participé"
                htmlFor="participants"
                hint={fiche.headcount !== null ? `Effectif prévu dans la fiche : ${fiche.headcount}. Un nombre suffit : aucune liste nominative.` : "Un nombre suffit : aucune liste nominative."}
              >
                <input id="participants" name="participants" type="number" min={0} step={1} inputMode="numeric" className="input w-40" defaultValue={review?.participants ?? ""} />
              </Field>
              <fieldset className="rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium text-slate-800">Indicateur mesurable (si pertinent)</legend>
                {fiche.indicateurs ? <p className="mb-3 whitespace-pre-line text-xs text-slate-600">Critères d&apos;évaluation prévus dans la fiche : {fiche.indicateurs}</p> : null}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Indicateur" htmlFor="indicatorLabel">
                    <input id="indicatorLabel" name="indicatorLabel" className="input" maxLength={300} defaultValue={review?.indicatorLabel} placeholder="Questionnaires rendus" />
                  </Field>
                  <Field label="Valeur visée" htmlFor="indicatorTarget">
                    <input id="indicatorTarget" name="indicatorTarget" className="input" maxLength={200} defaultValue={review?.indicatorTarget} placeholder="20 sur 24" />
                  </Field>
                  <Field label="Valeur obtenue" htmlFor="indicatorResult">
                    <input id="indicatorResult" name="indicatorResult" className="input" maxLength={200} defaultValue={review?.indicatorResult} placeholder="22 sur 24" />
                  </Field>
                </div>
              </fieldset>
              <Field label="Observations" htmlFor="observations" hint="Ce qui a bien fonctionné, ce qui a surpris. Ne nommez aucun élève.">
                <textarea id="observations" name="observations" rows={4} className="input" maxLength={6000} defaultValue={review?.observations} />
              </Field>
              <Field label="Pistes d'amélioration" htmlFor="improvements">
                <textarea id="improvements" name="improvements" rows={3} className="input" maxLength={6000} defaultValue={review?.improvements} />
              </Field>
              <SubmitButton>Enregistrer le bilan</SubmitButton>
            </ActionForm>
          </Card>
        ) : (
          <Card title="Bilan de l'action">
            {review ? (
              <>
                <DefinitionList
                  items={[
                    { term: "Élèves ayant participé", value: review.participants !== null ? `${review.participants}${fiche.headcount !== null ? ` (prévu : ${fiche.headcount})` : ""}` : "" },
                    {
                      term: "Indicateur mesuré",
                      value: review.indicatorLabel
                        ? `${review.indicatorLabel}${review.indicatorTarget ? `\nVisé : ${review.indicatorTarget}` : ""}${review.indicatorResult ? `\nObtenu : ${review.indicatorResult}` : ""}`
                        : "",
                    },
                    { term: "Observations", value: review.observations },
                    { term: "Pistes d'amélioration", value: review.improvements },
                  ]}
                />
              </>
            ) : (
              <Empty>Aucun bilan n&apos;a été renseigné pour cette action. Il est facultatif.</Empty>
            )}
          </Card>
        )}
        {review ? (
          <p className="text-xs text-slate-600">
            Bilan enregistré par {review.updatedByName} le {formatInstant(review.updatedAt, tz)}.
          </p>
        ) : null}
      </div>

      <div className="space-y-6">
        <Card title="Compte rendu de formation">
          <p className="mb-3 text-sm text-slate-700">
            Formation liée au projet : <strong>{FORMATION_LABELS[fiche.formation]}</strong>
            {fiche.formationDetail ? ` — ${fiche.formationDetail}` : ""}.
          </p>
          {view.reports.length === 0 ? (
            <Empty>Aucun compte rendu joint.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {view.reports.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div>
                    <a href={`/api/fiches/${id}/pieces/${p.id}`} className="link" download>
                      {p.label || p.filename}
                    </a>
                    <p className="text-xs text-slate-600">
                      {size(p.sizeBytes)} · joint par {p.uploadedByName} le {formatInstant(p.uploadedAt, tz)}
                    </p>
                  </div>
                  {view.canEdit ? (
                    <ActionForm action={deleteAttachmentAction} hideSuccess>
                      <input type="hidden" name="projectId" value={id} />
                      <input type="hidden" name="attachmentId" value={p.id} />
                      <SubmitButton className="btn-ghost text-red-800" confirm="Retirer ce compte rendu ?">
                        Retirer
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.canEdit ? (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <AttachmentUpload
                projectId={id}
                maxBytes={ATTACHMENT_MAX_BYTES}
                extensions={ATTACHMENT_EXTENSIONS}
                category="compte_rendu_formation"
                placeholder="Compte rendu de la formation suivie"
                submitLabel="Joindre le compte rendu"
              />
            </div>
          ) : null}
        </Card>
        {!view.canEdit && access.isTeam && core.archivedAt !== null ? (
          <Alert tone="neutral">
            <p>Le dossier est archivé : le bilan n&apos;est plus modifiable.</p>
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
