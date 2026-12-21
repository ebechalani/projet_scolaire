import { devLoginAction } from "@/app/actions/auth";
import { DEMO_IDENTITIES } from "@/server/demo/identities";
import { devLoginEnabled } from "@/server/env";

/** Liste des identités fictives. N'est jamais rendue hors de l'environnement de test local. */
export function DevLogin({ next }: { next?: string }) {
  if (!devLoginEnabled()) return null;
  const groups = [...new Set(DEMO_IDENTITIES.map((i) => i.group))];
  return (
    <section className="mt-8 rounded-2xl border border-dashed border-amber-400 bg-amber-50/70 p-5 sm:p-6" aria-labelledby="dev-login-title">
      <h2 id="dev-login-title" className="text-base font-bold text-amber-950">
        Connexion de test — identités fictives
      </h2>
      <p className="mt-1 text-sm text-amber-950">
        Ces comptes simulent ce que transmet Microsoft 365 (organisation et identifiant stable). Ils n&apos;existent que dans
        l&apos;environnement de test local et ne contournent pas Microsoft en production.
      </p>
      <div className="mt-4 space-y-4">
        {groups.map((group) => (
          <div key={group}>
            <h3 className="text-sm font-semibold text-slate-900">{group}</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {DEMO_IDENTITIES.filter((i) => i.group === group).map((identity) => (
                <li key={identity.key}>
                  <form action={devLoginAction}>
                    <input type="hidden" name="key" value={identity.key} />
                    {next ? <input type="hidden" name="suite" value={next} /> : null}
                    <button type="submit" className="h-full w-full rounded-lg border border-amber-200 bg-white px-3 py-2.5 text-left text-sm shadow-xs transition-colors hover:border-amber-400">
                      <span className="block font-semibold text-slate-900">{identity.displayName}</span>
                      <span className="block text-xs text-slate-600">{identity.description}</span>
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
