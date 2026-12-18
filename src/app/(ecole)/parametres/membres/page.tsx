import { startListImportAction } from "@/app/actions/member-imports";
import { deleteInvitationAction, inviteMemberAction, updateMemberAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { RoleFields } from "@/components/role-fields";
import { Alert, Badge, Card, Field } from "@/components/ui";
import { IMPORT_MAX_ENTRIES } from "@/domain/import-membres";
import { ROLE_LABELS } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { microsoftConfig } from "@/server/env";
import { listMembers } from "@/server/services/members";
import { loadReferentials } from "@/server/services/referentials";

const STATUS = {
  actif: { label: "Actif", tone: "success", symbol: "✓" },
  invite: { label: "Autorisé, jamais connecté", tone: "info", symbol: "✉" },
  desactive: { label: "Désactivé", tone: "danger", symbol: "⊘" },
} as const;

function count(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,4}$/.test(value)) return null;
  return Number(value);
}

export default async function MembersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireAdmin();
  const params = await searchParams;
  const error = typeof params.erreur === "string" ? params.erreur.slice(0, 400) : null;
  const imported = count(params.importes);
  const already = count(params.deja) ?? 0;
  const microsoftReady = microsoftConfig() !== null;
  const { members, cycles } = await asActor(actor, async (db) => ({
    members: await listMembers(db, actor),
    cycles: (await loadReferentials(db, actor)).cycles,
  }));
  const cycleName = (id: string) => cycles.find((c) => c.id === id)?.name ?? "";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {error ? (
        <div className="lg:col-span-3">
          <Alert tone="danger" title="L'import n'a pas abouti">
            <p>{error}</p>
          </Alert>
        </div>
      ) : null}
      {imported !== null ? (
        <div className="lg:col-span-3">
          <Alert tone="success" title="Import terminé">
            <p>
              {imported === 0 ? "Aucune nouvelle personne autorisée." : imported === 1 ? "1 personne autorisée." : `${imported} personnes autorisées.`}
              {already > 0 ? ` ${already} ${already === 1 ? "était déjà autorisée et n'a pas été modifiée" : "étaient déjà autorisées et n'ont pas été modifiées"}.` : ""}
            </p>
            <p>L&apos;accès devient effectif à la première connexion Microsoft 365 de chaque personne, avec l&apos;adresse indiquée.</p>
          </Alert>
        </div>
      ) : null}
      <div className="lg:col-span-2">
        <Card title={`Personnes autorisées (${members.length})`}>
          <ul className="divide-y divide-slate-200">
            {members.map((m) => (
              <li key={m.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {m.displayName} {m.id === actor.memberId ? <span className="font-normal text-slate-600">(vous)</span> : null}
                    </p>
                    <p className="text-sm text-slate-600">{m.email}</p>
                    <p className="text-sm text-slate-800">
                      {m.roles.map((r) => ROLE_LABELS[r]).join(" · ") || "Aucun rôle"}
                      {(m.roles.includes("direction_cycle") || m.roles.includes("vie_scolaire")) && m.cycleIds.length > 0 ? ` (${m.cycleIds.map(cycleName).join(", ")})` : ""}
                    </p>
                  </div>
                  <Badge tone={STATUS[m.status].tone} symbol={STATUS[m.status].symbol}>
                    {STATUS[m.status].label}
                  </Badge>
                </div>
                <details className="mt-2">
                  <summary className="link cursor-pointer text-sm">Modifier les droits</summary>
                  <ActionForm action={updateMemberAction} className="mt-3 space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                    <input type="hidden" name="memberId" value={m.id} />
                    <Field label="Nom affiché" htmlFor={`name-${m.id}`}>
                      <input id={`name-${m.id}`} name="displayName" className="input" defaultValue={m.displayName} required />
                    </Field>
                    <RoleFields roles={m.roles} cycleIds={m.cycleIds} cycles={cycles} />
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="disabled" defaultChecked={m.status === "desactive"} /> Désactiver l&apos;accès à cet établissement
                    </label>
                    <SubmitButton>Enregistrer les droits</SubmitButton>
                  </ActionForm>
                  {m.status === "invite" ? (
                    <ActionForm action={deleteInvitationAction} className="mt-2">
                      <input type="hidden" name="memberId" value={m.id} />
                      <SubmitButton className="btn-danger" confirm={`Retirer l'autorisation de ${m.email} ?`}>
                        Retirer cette autorisation
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </details>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="space-y-6">
        <Card title="Autoriser une personne">
          <ActionForm action={inviteMemberAction} className="space-y-3">
            <Field label="Adresse Microsoft 365 professionnelle" htmlFor="email" required hint="L'adresse exacte du compte, telle qu'elle sert à la connexion.">
              <input id="email" name="email" type="email" className="input" required />
            </Field>
            <Field label="Nom affiché" htmlFor="displayName" required>
              <input id="displayName" name="displayName" className="input" required minLength={2} />
            </Field>
            <RoleFields roles={["enseignant"]} cycleIds={[]} cycles={cycles} />
            <SubmitButton>Autoriser</SubmitButton>
          </ActionForm>
        </Card>
        <Card title="Importer plusieurs personnes" id="import">
          <ActionForm action={startListImportAction} className="space-y-3">
            <Field
              label="Liste d'adresses"
              htmlFor="import-list"
              required
              hint={`Une personne par ligne : « adresse », « Nom <adresse> » ou « Nom ; adresse ». Une liste copiée depuis Outlook ou un tableur convient. ${IMPORT_MAX_ENTRIES} adresses au plus.`}
            >
              <textarea id="import-list" name="liste" className="input min-h-32 font-mono text-sm" required />
            </Field>
            <SubmitButton className="btn-secondary">Vérifier la liste</SubmitButton>
          </ActionForm>
          <p className="hint mt-2">Rien n&apos;est autorisé à cette étape : vous choisissez ensuite les personnes et leurs rôles.</p>
          {microsoftReady ? (
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
              <p className="text-sm font-semibold text-slate-900">Depuis un groupe Microsoft 365</p>
              <a className="btn-secondary" href="/api/auth/microsoft/annuaire">
                Choisir parmi mes groupes
              </a>
              <form action="/api/auth/microsoft/annuaire" method="get" className="space-y-2">
                <Field label="Ou chercher un groupe par son nom" htmlFor="import-search">
                  <input id="import-search" name="recherche" className="input" minLength={2} maxLength={80} required />
                </Field>
                <button type="submit" className="btn-secondary">
                  Chercher ce groupe
                </button>
              </form>
              <p className="hint">
                Microsoft vous demandera votre accord pour lire vos groupes. Cette lecture exige que l&apos;administrateur Microsoft 365 de
                l&apos;établissement l&apos;ait autorisée pour l&apos;application (voir la documentation). N&apos;importez jamais un groupe
                d&apos;élèves ou de familles.
              </p>
            </div>
          ) : (
            <p className="hint mt-4 border-t border-slate-200 pt-4">
              L&apos;import depuis un groupe Microsoft 365 n&apos;est proposé que sur un serveur où la connexion Microsoft 365 est configurée.
            </p>
          )}
        </Card>
        <Alert tone="info" title="Comment l'accès est accordé">
          <p>
            Une personne n&apos;accède à l&apos;établissement que si elle est autorisée ici, nominativement. Appartenir au même domaine de messagerie
            ne suffit jamais. L&apos;accès devient effectif à sa première connexion Microsoft 365, depuis l&apos;organisation de l&apos;établissement
            et avec l&apos;adresse exacte saisie.
          </p>
          <p>Les changements de droits sont consignés dans le journal de l&apos;établissement.</p>
        </Alert>
      </div>
    </div>
  );
}
