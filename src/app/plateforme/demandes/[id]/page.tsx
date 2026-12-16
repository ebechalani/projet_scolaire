import Link from "next/link";
import { notFound } from "next/navigation";
import { decideRequestAction } from "@/app/actions/platform";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PublicShell } from "@/components/public-shell";
import { Alert, Badge, Card, DefinitionList, Field, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { getSession, requirePlatformAdmin } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getRequest, REQUEST_EVENT_LABELS, REQUEST_STATUS_LABELS } from "@/server/services/schools";

export const metadata = { title: "Demande d'inscription" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const identity = await requirePlatformAdmin();
  const session = await getSession();
  const { id } = await params;
  const request = await getRequest(identity, id).catch((error) => {
    if (error instanceof AppError || /uuid/.test(String(error))) notFound();
    throw error;
  });
  const open = request.status === "en_attente" || request.status === "complement_demande";

  return (
    <PublicShell session={session}>
      <p className="mb-3 text-sm">
        <Link href="/plateforme" className="link">
          ← Retour aux demandes
        </Link>
      </p>
      <PageHeader title={request.schoolName} subtitle={<Badge tone="info">{REQUEST_STATUS_LABELS[request.status]}</Badge>} />
      <div className="space-y-6">
        <Card title="Demande">
          <DefinitionList
            items={[
              { term: "Demandeur (identité Microsoft vérifiée)", value: `${request.requesterName}\n${request.requesterEmail}` },
              { term: "Fonction", value: request.requesterFunction },
              { term: "Coordonnées professionnelles", value: [request.contactEmail, request.contactPhone, request.address].filter(Boolean).join("\n") },
              { term: "Fuseau horaire", value: request.timezone },
              { term: "Organisation Microsoft", value: request.msTenantId },
              { term: "Déposée le", value: formatInstant(request.createdAt, request.timezone) },
            ]}
          />
          {request.sameTenantSchools && request.sameTenantSchools.length > 0 ? (
            <div className="mt-4">
              <Alert tone="info" title="Organisation Microsoft déjà connue">
                <p>
                  Cette organisation Microsoft est déjà rattachée à : {request.sameTenantSchools.join(", ")}. Plusieurs écoles peuvent
                  partager une organisation ; chaque espace reste séparé et l&apos;accès se décide membre par membre.
                </p>
              </Alert>
            </div>
          ) : null}
        </Card>

        <Card title="Suivi">
          <ol className="space-y-2 text-sm">
            {request.events.map((event) => (
              <li key={event.id} className="rounded-md bg-slate-50 px-3 py-2">
                <span className="font-semibold">{REQUEST_EVENT_LABELS[event.kind]}</span> — {event.actorName},{" "}
                {formatInstant(event.createdAt, request.timezone)}
                {event.message ? <p className="mt-1 whitespace-pre-line text-slate-700">{event.message}</p> : null}
              </li>
            ))}
          </ol>
        </Card>

        {open ? (
          <Card title="Décision">
            <ActionForm action={decideRequestAction} className="space-y-4">
              <input type="hidden" name="requestId" value={request.id} />
              <Field
                label="Motif ou complément attendu"
                htmlFor="message"
                hint="Obligatoire pour demander un complément ou refuser. Le demandeur lira ce texte."
              >
                <textarea id="message" name="message" rows={3} className="input" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton name="decision" value="approuver" confirm="Approuver cette demande et créer l'espace de l'établissement ?">
                  Approuver et créer l&apos;espace
                </SubmitButton>
                {request.status === "en_attente" ? (
                  <SubmitButton name="decision" value="complement" className="btn-secondary">
                    Demander un complément
                  </SubmitButton>
                ) : null}
                <SubmitButton name="decision" value="refuser" className="btn-danger">
                  Refuser
                </SubmitButton>
              </div>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </PublicShell>
  );
}
