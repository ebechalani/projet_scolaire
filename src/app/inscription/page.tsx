import { redirect } from "next/navigation";
import { replyRequestAction, submitRequestAction } from "@/app/actions/platform";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PublicShell } from "@/components/public-shell";
import { Alert, Badge, Card, DefinitionList, Field, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { TIMEZONES } from "@/domain/referentiel";
import { getSession } from "@/server/auth/session";
import { listMyRequests, REQUEST_EVENT_LABELS, REQUEST_STATUS_LABELS } from "@/server/services/schools";

export const metadata = { title: "Inscrire mon établissement" };

export default async function RegistrationPage() {
  const session = await getSession();
  if (!session) redirect("/?erreur=" + encodeURIComponent("Connectez-vous avec Microsoft 365 pour inscrire votre établissement."));
  const requests = await listMyRequests(session.identity);
  const open = requests.find((r) => r.status === "en_attente" || r.status === "complement_demande");

  return (
    <PublicShell session={session}>
      <PageHeader
        title="Inscrire mon établissement"
        subtitle="La demande est examinée par un administrateur de la plateforme avant toute activation."
      />
      <div className="space-y-6">
        {requests.map((request) => (
          <Card
            key={request.id}
            title={request.schoolName}
            actions={
              <Badge tone={request.status === "approuvee" ? "success" : request.status === "refusee" ? "danger" : request.status === "complement_demande" ? "warning" : "info"}>
                {REQUEST_STATUS_LABELS[request.status]}
              </Badge>
            }
          >
            <DefinitionList
              items={[
                { term: "Fonction du demandeur", value: request.requesterFunction },
                { term: "Coordonnées professionnelles", value: [request.contactEmail, request.contactPhone, request.address].filter(Boolean).join("\n") },
                { term: "Fuseau horaire", value: request.timezone },
                { term: "Déposée le", value: formatInstant(request.createdAt, request.timezone) },
              ]}
            />
            {request.status === "en_attente" ? (
              <div className="mt-4">
                <Alert tone="info" title="Demande en attente d'examen">
                  <p>Vous n&apos;avez pas encore accès aux projets. Vous serez nommé administrateur local dès l&apos;approbation.</p>
                </Alert>
              </div>
            ) : null}
            {request.status === "approuvee" ? (
              <div className="mt-4">
                <Alert tone="success" title="Demande approuvée">
                  <p>
                    L&apos;espace de votre établissement est créé. <a className="link" href="/espaces">Ouvrir mon accès</a>
                  </p>
                </Alert>
              </div>
            ) : null}
            {request.status === "refusee" ? (
              <div className="mt-4">
                <Alert tone="danger" title="Demande refusée">
                  <p>Motif : {request.decisionReason}</p>
                </Alert>
              </div>
            ) : null}
            {request.status === "complement_demande" ? (
              <div className="mt-4 space-y-3">
                <Alert tone="warning" title="Un complément vous est demandé">
                  <p>{request.decisionReason}</p>
                </Alert>
                <ActionForm action={replyRequestAction} resetOnSuccess>
                  <input type="hidden" name="requestId" value={request.id} />
                  <Field label="Votre réponse" htmlFor={`reponse-${request.id}`} required>
                    <textarea id={`reponse-${request.id}`} name="message" rows={3} className="input" required />
                  </Field>
                  <div className="mt-3">
                    <SubmitButton>Envoyer ma réponse</SubmitButton>
                  </div>
                </ActionForm>
              </div>
            ) : null}
            <h3 className="mt-5 text-sm font-semibold text-slate-900">Suivi de la demande</h3>
            <ol className="mt-2 space-y-2 text-sm">
              {request.events.map((event) => (
                <li key={event.id} className="rounded-md bg-slate-50 px-3 py-2">
                  <span className="font-semibold">{REQUEST_EVENT_LABELS[event.kind]}</span> — {event.actorName},{" "}
                  {formatInstant(event.createdAt, request.timezone)}
                  {event.message ? <p className="mt-1 whitespace-pre-line text-slate-700">{event.message}</p> : null}
                </li>
              ))}
            </ol>
          </Card>
        ))}

        {!open ? (
          <Card title={requests.length > 0 ? "Nouvelle demande" : "Votre demande"}>
            <p className="mb-4 text-sm text-slate-700">
              Vous êtes identifié avec le compte Microsoft <strong>{session.identity.email}</strong>. En cas d&apos;approbation, ce compte
              deviendra l&apos;administrateur local de l&apos;établissement.
            </p>
            <ActionForm action={submitRequestAction} className="space-y-4">
              <Field label="Nom de l'établissement" htmlFor="schoolName" required>
                <input id="schoolName" name="schoolName" className="input" required maxLength={200} />
              </Field>
              <Field label="Votre fonction" htmlFor="requesterFunction" required>
                <input id="requesterFunction" name="requesterFunction" className="input" required maxLength={200} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Adresse e-mail professionnelle de contact" htmlFor="contactEmail" required>
                  <input id="contactEmail" name="contactEmail" type="email" className="input" required defaultValue={session.identity.email} />
                </Field>
                <Field label="Téléphone professionnel" htmlFor="contactPhone">
                  <input id="contactPhone" name="contactPhone" className="input" maxLength={50} />
                </Field>
              </div>
              <Field label="Adresse de l'établissement" htmlFor="address">
                <textarea id="address" name="address" rows={2} className="input" maxLength={500} />
              </Field>
              <Field label="Fuseau horaire" htmlFor="timezone" required>
                <select id="timezone" name="timezone" className="input" defaultValue="Asia/Beirut">
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </Field>
              <SubmitButton>Envoyer la demande d&apos;inscription</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </PublicShell>
  );
}
