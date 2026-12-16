import Link from "next/link";
import { redirect } from "next/navigation";
import { chooseSchoolAction } from "@/app/actions/auth";
import { PublicShell } from "@/components/public-shell";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { resolveSession } from "@/server/auth/identity";
import { sessionToken } from "@/server/auth/session";
import { ROLE_LABELS } from "@/domain/referentiel";
import { listMyRequests, REQUEST_STATUS_LABELS } from "@/server/services/schools";

export const metadata = { title: "Mon accès" };

export default async function SpacesPage() {
  const token = await sessionToken();
  // Les invitations en attente sont rattachées à l'ouverture de cette page.
  const session = token ? await resolveSession(token, { relink: true }) : null;
  if (!session) redirect("/");
  const { identity, memberships } = session;
  const requests = await listMyRequests(identity);
  const usable = memberships.filter((m) => m.schoolStatus === "active");

  return (
    <PublicShell session={session}>
      <PageHeader title="Mon accès" subtitle="Choisissez l'espace dans lequel vous souhaitez travailler." />

      <div className="space-y-6">
        <Card title="Mes établissements">
          {memberships.length === 0 ? (
            <Alert tone="warning" title="Aucun établissement ne vous a autorisé">
              <p>
                Votre compte Microsoft est reconnu, mais il ne donne accès à aucun dossier. Demandez à l&apos;administrateur de votre
                établissement de vous autoriser avec l&apos;adresse <strong>{identity.email}</strong>, ou inscrivez votre établissement.
              </p>
            </Alert>
          ) : (
            <ul className="divide-y divide-slate-200">
              {memberships.map((m) => (
                <li key={m.memberId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-semibold text-slate-900">{m.schoolName}</p>
                    <p className="text-sm text-slate-600">{m.roles.map((r) => ROLE_LABELS[r]).join(" · ")}</p>
                  </div>
                  {m.schoolStatus === "active" ? (
                    <form action={chooseSchoolAction}>
                      <input type="hidden" name="schoolId" value={m.schoolId} />
                      <button type="submit" className="btn-primary">
                        {session.actor?.schoolId === m.schoolId ? "Continuer dans cet espace" : "Entrer dans cet espace"}
                      </button>
                    </form>
                  ) : (
                    <Badge tone="danger" symbol="⊘">
                      Établissement suspendu
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {usable.length > 1 ? (
            <p className="hint mt-3">Vous êtes autorisé dans plusieurs établissements : l&apos;espace actif est toujours celui que vous choisissez ici.</p>
          ) : null}
        </Card>

        <Card
          title="Inscription d'un établissement"
          actions={
            <Link href="/inscription" className="btn-secondary">
              {requests.length > 0 ? "Suivre ma demande" : "Inscrire mon établissement"}
            </Link>
          }
        >
          {requests.length === 0 ? (
            <p className="text-sm text-slate-700">Vous n&apos;avez déposé aucune demande d&apos;inscription.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">{r.schoolName}</span>
                  <Badge tone={r.status === "approuvee" ? "success" : r.status === "refusee" ? "danger" : "info"}>{REQUEST_STATUS_LABELS[r.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {identity.platformAdmin ? (
          <Card title="Administration de la plateforme" actions={<Link href="/plateforme" className="btn-secondary">Ouvrir</Link>}>
            <p className="text-sm text-slate-700">
              Vous êtes super-administrateur : vous examinez les demandes d&apos;inscription et gérez les établissements, sans accès au
              contenu de leurs dossiers.
            </p>
          </Card>
        ) : null}

        <Card title="Mon identité Microsoft">
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="font-semibold text-slate-700">Nom</dt>
              <dd>{identity.displayName}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-700">Adresse</dt>
              <dd>{identity.email}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-700">Identifiant stable (organisation:personne)</dt>
              <dd className="break-all font-mono text-xs">
                {identity.msTenantId}:{identity.msObjectId}
              </dd>
            </div>
          </dl>
          <p className="hint mt-2">Cet identifiant sert à désigner un super-administrateur dans la configuration du serveur (PLATFORM_ADMINS).</p>
        </Card>
      </div>
    </PublicShell>
  );
}
