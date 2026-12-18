import Link from "next/link";
import { confirmImportAction, discardImportAction } from "@/app/actions/member-imports";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ImportPeople } from "@/components/import-people";
import { RoleFields } from "@/components/role-fields";
import { Alert, Card } from "@/components/ui";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { AppError } from "@/server/errors";
import { getImport, type MemberImport } from "@/server/services/member-imports";
import { loadReferentials } from "@/server/services/referentials";

export default async function MemberImportPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin();
  const { id } = await params;
  const { current, gone, cycles } = await asActor(actor, async (db) => {
    const loaded = await getImport(db, actor, id).then(
      (proposal) => ({ current: proposal as MemberImport | null, gone: null as string | null }),
      (error: unknown) => {
        if (!(error instanceof AppError)) throw error;
        return { current: null, gone: error.message as string | null };
      },
    );
    return { ...loaded, cycles: (await loadReferentials(db, actor)).cycles };
  });

  if (!current) {
    return (
      <div className="space-y-4">
        <Alert tone="warning" title="Proposition d'import indisponible">
          <p>{gone ?? "Cette proposition d'import n'existe plus."}</p>
        </Alert>
        <Link className="btn-secondary" href="/parametres/membres">
          Revenir aux membres
        </Link>
      </div>
    );
  }

  const discard = (
    <ActionForm action={discardImportAction} hideSuccess>
      <input type="hidden" name="importId" value={current.id} />
      <SubmitButton className="btn-secondary">Abandonner cet import</SubmitButton>
    </ActionForm>
  );
  const fresh = current.entries.filter((e) => !e.alreadyMember).length;

  return (
    <div className="space-y-6">
      <Alert tone="info" title="Aperçu avant import">
        <p>
          Rien n&apos;est encore autorisé. Seules les personnes que vous cochez seront autorisées, chacune nominativement ; leur accès ne
          deviendra effectif qu&apos;à leur première connexion Microsoft 365 avec l&apos;adresse indiquée.
        </p>
        <p>Cette proposition est temporaire : elle est supprimée dès l&apos;import ou l&apos;abandon, et au plus tard une heure après sa création.</p>
      </Alert>

      {current.entries.length === 0 ? (
        <Card title={current.label}>
          {current.groups.length === 0 ? (
            <p className="text-sm text-slate-700">Aucun groupe à proposer. Essayez une recherche par nom depuis la page des membres.</p>
          ) : (
            <>
              <p className="mb-3 text-sm text-slate-700">
                Choisissez un groupe d&apos;adultes de l&apos;établissement (équipe, service). N&apos;importez jamais un groupe d&apos;élèves ou
                de familles. Microsoft sera interrogé à nouveau pour lire ses membres.
              </p>
              <ul className="divide-y divide-slate-200">
                {current.groups.map((group) => (
                  <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-semibold text-slate-900">{group.name}</p>
                      {group.mail ? <p className="text-sm text-slate-600">{group.mail}</p> : null}
                    </div>
                    <a className="btn-secondary" href={`/api/auth/microsoft/annuaire?groupe=${group.id}`}>
                      Voir les membres<span className="sr-only"> du groupe {group.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-4">{discard}</div>
        </Card>
      ) : (
        <Card title={`${current.label} — ${current.entries.length} ${current.entries.length === 1 ? "personne" : "personnes"}`}>
          {current.skipped > 0 ? (
            <p className="mb-3 text-sm text-slate-700">
              {current.source === "liste"
                ? `${current.skipped} ${current.skipped === 1 ? "ligne illisible a été ignorée" : "lignes illisibles ont été ignorées"}.`
                : `${current.skipped} ${current.skipped === 1 ? "membre a été écarté" : "membres ont été écartés"} (compte invité d'une autre organisation, sous-groupe ou adresse inexploitable).`}
            </p>
          ) : null}
          {fresh === 0 ? (
            <p className="mb-3 text-sm text-slate-700">Toutes ces personnes sont déjà autorisées : il n&apos;y a rien à importer.</p>
          ) : null}
          <ActionForm action={confirmImportAction} className="space-y-4" resetOnSuccess={false}>
            <input type="hidden" name="importId" value={current.id} />
            <ImportPeople people={current.entries} />
            <RoleFields roles={["enseignant"]} cycleIds={[]} cycles={cycles} />
            <p className="hint">Les mêmes rôles sont attribués à toutes les personnes cochées. Vous pourrez ensuite ajuster chacune dans la liste des membres.</p>
            {fresh > 0 ? <SubmitButton>Autoriser les personnes cochées</SubmitButton> : null}
          </ActionForm>
          <div className="mt-4">{discard}</div>
        </Card>
      )}
    </div>
  );
}
