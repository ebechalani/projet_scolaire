import { deleteInvitationAction, inviteMemberAction, updateMemberAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Card, Field } from "@/components/ui";
import { ROLE_LABELS, ROLES, type Role } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listMembers } from "@/server/services/members";
import { loadReferentials, type Cycle } from "@/server/services/referentials";

const STATUS = {
  actif: { label: "Actif", tone: "success", symbol: "✓" },
  invite: { label: "Autorisé, jamais connecté", tone: "info", symbol: "✉" },
  desactive: { label: "Désactivé", tone: "danger", symbol: "⊘" },
} as const;

function RoleFields({ roles, cycleIds, cycles }: { roles: Role[]; cycleIds: string[]; cycles: Cycle[] }) {
  return (
    <>
      <fieldset>
        <legend className="label">Rôles</legend>
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {ROLES.map((role) => (
            <label key={role} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="roles" value={role} defaultChecked={roles.includes(role)} /> {ROLE_LABELS[role]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Cycles suivis (direction du cycle, vie scolaire)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {cycles.map((cycle) => (
            <label key={cycle.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="cycleIds" value={cycle.id} defaultChecked={cycleIds.includes(cycle.id)} /> {cycle.name}
            </label>
          ))}
        </div>
        <p className="hint">Sans case cochée, la direction de cycle ou la vie scolaire suit tous les cycles. Sans effet pour les autres rôles.</p>
      </fieldset>
    </>
  );
}

export default async function MembersPage() {
  const actor = await requireAdmin();
  const { members, cycles } = await asActor(actor, async (db) => ({
    members: await listMembers(db, actor),
    cycles: (await loadReferentials(db, actor)).cycles,
  }));
  const cycleName = (id: string) => cycles.find((c) => c.id === id)?.name ?? "";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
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
