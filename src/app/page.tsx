import { redirect } from "next/navigation";
import { DevLogin } from "@/components/dev-login";
import { Icon, type IconName } from "@/components/icons";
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
    <PublicShell session={null} wide>
      <div className="grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-raised lg:grid-cols-[1.05fr_1fr]">
        <div className="relative flex flex-col justify-between gap-10 bg-sidebar p-7 text-white sm:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{ background: "radial-gradient(60rem 30rem at 110% -10%, var(--color-sidebar-accent), transparent 60%)" }}
          />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sidebar-accent">Fiches action · calendrier · validations</p>
            <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">Projets scolaires</h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-white/80">
              Une fiche action saisie une seule fois : elle alimente le calendrier, les validations, le budget et les courriers.
              Chacun voit où en est le projet, qui doit agir et ce qui reste à faire.
            </p>
          </div>
          <ul className="relative space-y-4 text-sm text-white/85">
            {POINTS.map((point) => (
              <li key={point.text} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sidebar-accent">
                  <Icon name={point.icon} className="h-4 w-4" />
                </span>
                <span className="leading-relaxed">{point.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col justify-center p-7 sm:p-10">
          <h2 className="text-xl font-semibold text-slate-900">Accéder à mon établissement</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Utilisez le compte Microsoft 365 professionnel ou scolaire fourni par votre établissement.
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
            <div className="mt-7 flex flex-col gap-3">
              <a className="btn-primary justify-center px-5 py-3 text-base" href="/api/auth/microsoft/login">
                <MicrosoftMark />
                Se connecter avec Microsoft 365
              </a>
              <a className="btn-secondary justify-center px-5 py-3 text-base" href="/api/auth/microsoft/login?suite=/inscription">
                Inscrire mon établissement
              </a>
              <p className="hint">L&apos;inscription d&apos;un établissement est examinée avant l&apos;ouverture de son espace.</p>
            </div>
          ) : (
            <div className="mt-7">
              <Alert tone="warning" title="Connexion Microsoft 365 non configurée">
                <p>
                  Les identifiants de l&apos;application Microsoft Entra ID ne sont pas renseignés sur ce serveur (variables
                  MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET). La connexion et l&apos;inscription des établissements seront
                  disponibles dès qu&apos;ils le seront.
                </p>
              </Alert>
            </div>
          )}
        </div>
      </div>
      <DevLogin />
    </PublicShell>
  );
}

const POINTS: { icon: IconName; text: string }[] = [
  { icon: "user", text: "Le personnel se connecte avec le compte Microsoft 365 professionnel ou scolaire de son établissement." },
  { icon: "shield", text: "Chaque établissement dispose d'un espace strictement séparé, activé après approbation de sa demande." },
  { icon: "megaphone", text: "Les familles n'ont aucun compte à créer : elles reçoivent les documents par les canaux habituels de l'école." },
];

/** Repère visuel à quatre carreaux, sans reprendre le logotype de l'éditeur. */
function MicrosoftMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
      <rect x="1" y="1" width="6.2" height="6.2" rx="0.6" />
      <rect x="8.8" y="1" width="6.2" height="6.2" rx="0.6" opacity="0.8" />
      <rect x="1" y="8.8" width="6.2" height="6.2" rx="0.6" opacity="0.8" />
      <rect x="8.8" y="8.8" width="6.2" height="6.2" rx="0.6" opacity="0.6" />
    </svg>
  );
}
