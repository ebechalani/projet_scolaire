import { redirect } from "next/navigation";
import { DevLogin } from "@/components/dev-login";
import { PublicShell } from "@/components/public-shell";
import { Alert } from "@/components/ui";
import { getSession } from "@/server/auth/session";
import { devLoginMisconfigured, microsoftConfig } from "@/server/env";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  if (session) redirect(session.actor ? "/accueil" : "/espaces");
  const params = await searchParams;
  const error = typeof params.erreur === "string" ? params.erreur.slice(0, 300) : null;
  const microsoftReady = microsoftConfig() !== null;

  return (
    <PublicShell session={null}>
      <div className="card p-6 sm:p-10">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Projets scolaires</h1>
        <p className="mt-3 text-base text-slate-700">
          Une fiche action saisie une seule fois : elle alimente le calendrier, les validations, le budget et les courriers.
          Chacun voit où en est le projet, qui doit agir et ce qui reste à faire.
        </p>

        {error ? (
          <div className="mt-6">
            <Alert tone="danger" title="Connexion impossible">
              <p>{error}</p>
            </Alert>
          </div>
        ) : null}
        {devLoginMisconfigured() ? (
          <div className="mt-6">
            <Alert tone="danger" title="Configuration refusée">
              <p>AUTH_DEV_LOGIN est défini en production : la connexion de test reste désactivée. Retirez cette variable.</p>
            </Alert>
          </div>
        ) : null}

        {microsoftReady ? (
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <a className="btn-primary px-5 py-3 text-base" href="/api/auth/microsoft/login">
              Se connecter avec Microsoft 365
            </a>
            <a className="btn-secondary px-5 py-3 text-base" href="/api/auth/microsoft/login?suite=/inscription">
              Inscrire mon établissement
            </a>
          </div>
        ) : (
          <div className="mt-8">
            <Alert tone="warning" title="Connexion Microsoft 365 non configurée">
              <p>
                Les identifiants de l&apos;application Microsoft Entra ID ne sont pas renseignés sur ce serveur (variables
                MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET). La connexion et l&apos;inscription des établissements seront
                disponibles dès qu&apos;ils le seront.
              </p>
            </Alert>
          </div>
        )}

        <ul className="mt-8 space-y-2 text-sm text-slate-700">
          <li>• Le personnel se connecte avec le compte Microsoft 365 professionnel ou scolaire de son établissement.</li>
          <li>• Chaque établissement dispose d&apos;un espace strictement séparé, activé après approbation de sa demande.</li>
          <li>• Les familles n&apos;ont aucun compte à créer : elles reçoivent les documents par les canaux habituels de l&apos;école.</li>
        </ul>
      </div>
      <DevLogin />
    </PublicShell>
  );
}
