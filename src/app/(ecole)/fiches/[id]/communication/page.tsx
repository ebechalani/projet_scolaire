import { notFound } from "next/navigation";
import { createRequestAction, updateRequestAction, withdrawRequestAction } from "@/app/actions/communication";
import { deleteMediaAction, mediaCaptionAction, mediaRightsAction } from "@/app/actions/medias";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CommStatusBadge, MediaCard } from "@/components/media-card";
import { MediaUpload } from "@/components/media-upload";
import { Alert, Badge, Card, Empty, Field } from "@/components/ui";
import { formatDateLong, formatInstant, todayIn } from "@/domain/dates";
import { CHANNEL_LABELS, CHANNELS, RIGHTS_BASES, RIGHTS_BASIS_LABELS, type Channel } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { listProjectRequests, type CommRequest } from "@/server/services/communication";
import { listProjectMedia, MEDIA_EXTENSIONS, MEDIA_MAX_BYTES, type MediaItem } from "@/server/services/media";

export const metadata = { title: "Communication" };

function ChannelBoxes({ name, selected, only }: { name: string; selected: Channel[]; only?: Channel[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {(only ?? CHANNELS).map((c) => (
        <label key={c} className="flex items-center gap-2 text-sm">
          <input type="checkbox" name={name} value={c} defaultChecked={selected.includes(c)} /> {CHANNEL_LABELS[c]}
        </label>
      ))}
    </div>
  );
}

function RequestFields({ request, media, defaultTitle }: { request?: CommRequest; media: MediaItem[]; defaultTitle: string }) {
  const chosen = new Set(request?.media.map((m) => m.id) ?? []);
  const key = request?.id ?? "nouvelle";
  return (
    <>
      <Field label="Titre" htmlFor={`titre-${key}`} required>
        <input id={`titre-${key}`} name="title" className="input" maxLength={200} required defaultValue={request?.title ?? defaultTitle} />
      </Field>
      <Field label="Texte proposé" htmlFor={`texte-${key}`} required hint="Le service communication pourra l'adapter. N'y nommez aucun élève.">
        <textarea id={`texte-${key}`} name="body" rows={6} className="input" maxLength={8000} required minLength={10} defaultValue={request?.body} />
      </Field>
      <fieldset>
        <legend className="label">Canaux souhaités</legend>
        <ChannelBoxes name="channels" selected={request?.channels ?? []} />
      </fieldset>
      <Field label="Publication souhaitée pour le" htmlFor={`date-${key}`} hint="Facultatif. Sert d'échéance dans le calendrier du service communication.">
        <input id={`date-${key}`} name="dueDate" type="date" className="input w-48" defaultValue={request?.dueDate ?? ""} />
      </Field>
      <fieldset>
        <legend className="label">Supports à transmettre</legend>
        {media.length === 0 ? (
          <p className="text-sm text-slate-600">Aucun média dans la médiathèque du projet.</p>
        ) : (
          <ul className="space-y-1">
            {media.map((m) => (
              <li key={m.id}>
                <label className={`flex items-start gap-2 text-sm ${m.rights.authorized ? "" : "text-slate-500"}`}>
                  <input type="checkbox" name="mediaIds" value={m.id} defaultChecked={chosen.has(m.id)} disabled={!m.rights.authorized} className="mt-1" />
                  <span>
                    {m.filename}
                    {m.caption ? ` — ${m.caption}` : ""}
                    {m.rights.authorized ? (
                      <span className="block text-xs text-slate-600">Autorisé pour : {m.rights.channels.map((c) => CHANNEL_LABELS[c]).join(", ")}</span>
                    ) : (
                      <span className="block text-xs">Privé : déclarez d&apos;abord ses droits de diffusion dans la médiathèque.</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </>
  );
}

export default async function ProjectCommunicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  // Rubrique réservée à l'équipe : pour toute autre personne, elle n'existe pas.
  if (!dossier.access.isTeam) notFound();
  const { core } = dossier.project;
  const tz = actor.school.timezone;
  const today = todayIn(tz);
  const { media, communication } = await asActor(actor, async (db) => ({
    media: await listProjectMedia(db, actor, id),
    communication: await listProjectRequests(db, actor, id, today),
  }));
  const writable = core.archivedAt === null;
  const canAddMedia = writable && !["refusee", "annulee"].includes(core.status);

  return (
    <div className="space-y-6">
      <Card id="mediatheque" title="Médiathèque du projet">
        <p className="mb-4 text-sm text-slate-700">
          Photos et supports sont <strong>privés par défaut</strong> : seule l&apos;équipe du projet les voit. Le service communication n&apos;accède à un média
          qu&apos;après une déclaration explicite de ses droits de diffusion, et seulement s&apos;il figure dans une demande.
        </p>
        {media.length === 0 ? (
          <Empty>Aucun média pour ce projet.</Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {media.map((m) => (
              <MediaCard
                key={m.id}
                timezone={tz}
                media={{
                  id: m.id, filename: m.filename, kind: m.kind, caption: m.caption, isImage: m.isImage, sizeBytes: m.sizeBytes,
                  authorized: m.rights.authorized, channels: m.rights.channels, basis: m.rights.basis, rightsByName: m.rights.byName, rightsAt: m.rights.at,
                }}
              >
                <p className="mt-1 text-xs text-slate-600">
                  Déposé par {m.uploadedByName} le {formatInstant(m.uploadedAt, tz)}
                  {m.requests.length > 0 ? ` · cité dans ${m.requests.length} demande${m.requests.length > 1 ? "s" : ""}` : ""}
                </p>
                {writable ? (
                  <div className="mt-2 space-y-2 border-t border-slate-200 pt-2">
                    <details>
                      <summary className="link cursor-pointer text-sm">Droits de diffusion</summary>
                      <ActionForm action={mediaRightsAction} className="mt-2 space-y-2">
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="mediaId" value={m.id} />
                        <fieldset>
                          <legend className="text-xs font-semibold text-slate-700">Canaux autorisés</legend>
                          <ChannelBoxes name="channels" selected={m.rights.channels} />
                        </fieldset>
                        <fieldset>
                          <legend className="text-xs font-semibold text-slate-700">Sur quoi repose l&apos;autorisation ?</legend>
                          {RIGHTS_BASES.map((b) => (
                            <label key={b} className="flex items-start gap-2 text-sm">
                              <input type="radio" name="basis" value={b} defaultChecked={m.rights.basis === b} className="mt-1" /> {RIGHTS_BASIS_LABELS[b]}
                            </label>
                          ))}
                        </fieldset>
                        <label className="flex items-start gap-2 text-sm font-medium">
                          <input type="checkbox" name="confirmed" className="mt-1" /> Je confirme avoir vérifié les droits de diffusion de ce média pour les canaux
                          cochés.
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <SubmitButton className="btn-secondary">Enregistrer les droits</SubmitButton>
                          {m.rights.authorized ? (
                            <SubmitButton className="btn-ghost" name="withdraw" value="1" confirm="Rendre ce média de nouveau privé ?">
                              Rendre privé
                            </SubmitButton>
                          ) : null}
                        </div>
                      </ActionForm>
                    </details>
                    <details>
                      <summary className="link cursor-pointer text-sm">Légende</summary>
                      <ActionForm action={mediaCaptionAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="mediaId" value={m.id} />
                        <label className="grow">
                          <span className="sr-only">Légende de {m.filename}</span>
                          <input name="caption" className="input" maxLength={300} defaultValue={m.caption} />
                        </label>
                        <SubmitButton className="btn-secondary">Enregistrer</SubmitButton>
                      </ActionForm>
                    </details>
                    <ActionForm action={deleteMediaAction} hideSuccess>
                      <input type="hidden" name="projectId" value={id} />
                      <input type="hidden" name="mediaId" value={m.id} />
                      <SubmitButton className="btn-ghost text-red-800" confirm={`Supprimer définitivement « ${m.filename} » ?`}>
                        Supprimer
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}
              </MediaCard>
            ))}
          </ul>
        )}
        {canAddMedia ? (
          <div className="mt-4 border-t border-slate-200 pt-4">
            <MediaUpload projectId={id} maxBytes={MEDIA_MAX_BYTES} extensions={MEDIA_EXTENSIONS} />
          </div>
        ) : null}
      </Card>

      <Card id="demandes" title="Demandes au service communication">
        {communication.need ? (
          <p className="mb-4 whitespace-pre-line rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
            <span className="font-semibold">Besoins de communication indiqués dans la fiche : </span>
            {communication.need}
          </p>
        ) : null}
        {communication.requests.length === 0 ? (
          <Empty>Aucune demande pour ce projet.</Empty>
        ) : (
          <ul className="space-y-4">
            {communication.requests.map((r) => (
              <li key={r.id} className="rounded-md border border-slate-200 p-3" id={`demande-${r.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{r.title}</h3>
                  <CommStatusBadge status={r.status} />
                  {r.late ? (
                    <Badge tone="danger" symbol="!">
                      Échéance dépassée
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Demandée par {r.requestedByName} le {formatInstant(r.requestedAt, tz)} · {r.channels.map((c) => CHANNEL_LABELS[c]).join(", ")}
                  {r.dueDate ? ` · pour le ${formatDateLong(r.dueDate)}` : ""}
                  {r.media.length > 0 ? ` · ${r.media.length} support${r.media.length > 1 ? "s" : ""}` : ""}
                </p>
                {r.commNote ? (
                  <p className="mt-2 whitespace-pre-line rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    <span className="font-semibold">Message du service communication{r.handledByName ? ` (${r.handledByName})` : ""} : </span>
                    {r.commNote}
                  </p>
                ) : null}
                {r.status === "publie" ? (
                  <p className="mt-2 text-sm text-slate-800">
                    Publication indiquée par {r.publishedByName}
                    {r.publishedAt ? ` le ${formatInstant(r.publishedAt, tz)}` : ""} — {r.publishedChannels.map((c) => CHANNEL_LABELS[c]).join(", ")}
                    {r.publicationRef ? ` — ${r.publicationRef}` : ""}.
                  </p>
                ) : null}
                {r.media.some((m) => !m.authorized) ? (
                  <p className="mt-2 text-sm text-amber-900">
                    ⚠ Un support de cette demande est privé ({r.media.filter((m) => !m.authorized).map((m) => m.filename).join(", ")}) : le service communication ne le
                    voit pas et ne peut pas le publier.
                  </p>
                ) : null}
                {r.finalText ? (
                  <details className="mt-2">
                    <summary className="link cursor-pointer text-sm">Texte retenu par le service communication</summary>
                    <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{r.finalText}</p>
                  </details>
                ) : null}
                <details className="mt-2">
                  <summary className="link cursor-pointer text-sm">{r.status === "a_preparer" && writable ? "Voir ou modifier la demande" : "Voir le texte proposé"}</summary>
                  {r.status === "a_preparer" && writable ? (
                    <>
                      <ActionForm action={updateRequestAction} className="mt-3 space-y-3">
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="requestId" value={r.id} />
                        <RequestFields request={r} media={media} defaultTitle={core.title} />
                        <SubmitButton className="btn-secondary">Enregistrer les modifications</SubmitButton>
                      </ActionForm>
                      <ActionForm action={withdrawRequestAction} className="mt-2" hideSuccess>
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="requestId" value={r.id} />
                        <SubmitButton className="btn-ghost text-red-800" confirm="Retirer cette demande ?">
                          Retirer la demande
                        </SubmitButton>
                      </ActionForm>
                    </>
                  ) : (
                    <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{r.body}</p>
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}

        {communication.canRequest ? (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Nouvelle demande</h3>
            <ActionForm action={createRequestAction} className="space-y-3">
              <input type="hidden" name="projectId" value={id} />
              <RequestFields media={media} defaultTitle={core.title} />
              <SubmitButton>Adresser la demande au service communication</SubmitButton>
            </ActionForm>
            <p className="hint mt-2">
              Le service communication prépare puis publie lui-même, sur les canaux habituels de l&apos;établissement : l&apos;application ne publie rien.
            </p>
          </div>
        ) : writable ? (
          <div className="mt-4">
            <Alert tone="info">
              <p>Une demande peut être adressée au service communication une fois la fiche validée.</p>
            </Alert>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
