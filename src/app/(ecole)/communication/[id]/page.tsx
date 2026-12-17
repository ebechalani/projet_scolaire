import Link from "next/link";
import { notFound } from "next/navigation";
import { handleRequestAction } from "@/app/actions/communication";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CommStatusBadge, MediaCard } from "@/components/media-card";
import { Alert, Badge, Card, DefinitionList, Empty, Field } from "@/components/ui";
import { formatDateLong, formatInstant, todayIn } from "@/domain/dates";
import { CHANNEL_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { canViewCommunication, getEditorialRequest } from "@/server/services/communication";

export const metadata = { title: "Demande de communication" };

export default async function CommunicationRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  if (!canViewCommunication(actor)) notFound();
  const tz = actor.school.timezone;
  let item;
  try {
    item = await asActor(actor, (db) => getEditorialRequest(db, actor, id, todayIn(tz)));
  } catch (error) {
    if (error instanceof AppError) notFound();
    throw error;
  }
  const { project } = item;

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href="/communication" className="link">
          ← Calendrier éditorial
        </Link>
      </p>
      <header className="mb-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{item.title}</h1>
          <CommStatusBadge status={item.status} />
          {item.late ? (
            <Badge tone="danger" symbol="!">
              Échéance dépassée
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-slate-700">
          Demandée par {item.requestedByName} le {formatInstant(item.requestedAt, tz)}
          {item.dueDate ? ` · publication souhaitée pour le ${formatDateLong(item.dueDate)}` : " · sans échéance"}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {project.cancelled ? (
            <Alert tone="danger" title={`Action ${project.statusLabel.toLowerCase()}`}>
              <p>Cette demande ne peut pas être publiée.</p>
            </Alert>
          ) : null}
          <Card title="Texte proposé par l'équipe">
            <p className="whitespace-pre-line text-sm text-slate-900">{item.body}</p>
          </Card>

          <Card title="Supports autorisés">
            {item.media.length === 0 ? (
              <Empty>Aucun support autorisé n&apos;accompagne cette demande.</Empty>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2">
                {item.media.map((m) => (
                  <MediaCard key={m.id} media={m} timezone={tz} />
                ))}
              </ul>
            )}
            {item.hiddenMedia > 0 ? (
              <p className="mt-3 text-sm text-amber-900">
                ⚠ {item.hiddenMedia} support{item.hiddenMedia > 1 ? "s" : ""} de cette demande {item.hiddenMedia > 1 ? "sont privés" : "est privé"} : les droits de diffusion
                n&apos;ont pas été déclarés ou ont été retirés. Vous ne pouvez ni {item.hiddenMedia > 1 ? "les" : "le"} voir ni {item.hiddenMedia > 1 ? "les" : "le"} publier.
              </p>
            ) : null}
            <p className="hint mt-3">Un support n&apos;est publiable que sur les canaux pour lesquels l&apos;équipe a déclaré les droits de diffusion.</p>
          </Card>

          <Card title="Traitement par le service communication">
            <ActionForm action={handleRequestAction} className="space-y-4" resetOnSuccess={false}>
              <input type="hidden" name="requestId" value={item.id} />
              <input type="hidden" name="projectId" value={item.projectId} />
              <Field label="Texte retenu" htmlFor="finalText" hint="Facultatif : la version que vous publiez, si elle diffère du texte proposé. L'équipe la verra.">
                <textarea id="finalText" name="finalText" rows={6} className="input" maxLength={8000} defaultValue={item.finalText} />
              </Field>
              <Field label="Message à l'équipe" htmlFor="commNote" hint="Obligatoire pour remettre la demande « À préparer ».">
                <textarea id="commNote" name="commNote" rows={2} className="input" maxLength={2000} defaultValue={item.commNote} />
              </Field>
              <fieldset className="rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium text-slate-800">Publication</legend>
                <p className="mb-2 text-xs text-slate-600">
                  L&apos;application ne publie rien : indiquez ici ce que vous avez publié vous-même, sur les canaux demandés par l&apos;équipe.
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {item.channels.map((c) => (
                    <label key={c} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="publishedChannels" value={c} defaultChecked={item.publishedChannels.includes(c)} /> {CHANNEL_LABELS[c]}
                    </label>
                  ))}
                </div>
                <div className="mt-3">
                  <Field label="Lien ou référence de la publication" htmlFor="publicationRef">
                    <input id="publicationRef" name="publicationRef" className="input" maxLength={500} defaultValue={item.publicationRef} />
                  </Field>
                </div>
                <label className="mt-3 flex items-start gap-2 text-sm font-medium">
                  <input type="checkbox" name="rightsChecked" className="mt-1" /> J&apos;ai contrôlé les droits de diffusion : chaque support publié est autorisé pour
                  chacun des canaux cochés.
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <SubmitButton name="status" value="pret" className={item.status === "a_preparer" ? "btn-primary" : "btn-secondary"}>
                  {item.status === "pret" ? "Enregistrer (reste « Prêt »)" : "Marquer « Prêt »"}
                </SubmitButton>
                <SubmitButton name="status" value="publie" className={item.status === "pret" ? "btn-primary" : "btn-secondary"}>
                  {item.status === "publie" ? "Mettre à jour la publication" : "Indiquer la publication"}
                </SubmitButton>
                <SubmitButton name="status" value="a_preparer" className="btn-ghost">
                  {item.status === "a_preparer" ? "Enregistrer (reste « À préparer »)" : "Remettre « À préparer »"}
                </SubmitButton>
              </div>
            </ActionForm>
            {item.status === "publie" ? (
              <p className="mt-3 text-sm text-slate-800">
                Publication indiquée par {item.publishedByName}
                {item.publishedAt ? ` le ${formatInstant(item.publishedAt, tz)}` : ""}.
              </p>
            ) : null}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="L'action">
            <DefinitionList
              items={[
                { term: "Intitulé", value: project.title },
                { term: "Type", value: project.typeLabel },
                { term: "Date", value: project.period },
                { term: "Lieu", value: project.location },
                { term: "Classes", value: project.classNames.join(", ") },
                { term: "Organisateur", value: project.organizerName },
                { term: "État de la fiche", value: project.statusLabel },
              ]}
            />
            <p className="hint mt-3">Vous voyez ce qui est utile à la publication. Le reste du dossier (budget, validations, notes internes) ne vous est pas ouvert.</p>
          </Card>
          <Card title="Canaux demandés">
            <ul className="list-inside list-disc text-sm text-slate-900">
              {item.channels.map((c) => (
                <li key={c}>{CHANNEL_LABELS[c]}</li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
