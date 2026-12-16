import { deletePeriodAction, grantExceptionAction, revokeExceptionAction, savePeriodAction } from "@/app/actions/calendar";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/ui";
import { formatInstant, formatPeriod } from "@/domain/dates";
import { ACTION_TYPE_LABELS, ACTION_TYPES, PERIOD_KIND_LABELS, PERIOD_KINDS } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listDirectory } from "@/server/services/members";
import { listPeriodsWithExceptions, type PeriodItem } from "@/server/services/periods";
import { loadReferentials, type Level } from "@/server/services/referentials";

function PeriodFields({ period, levels }: { period?: PeriodItem; levels: Level[] }) {
  return (
    <div className="space-y-3">
      {period ? <input type="hidden" name="id" value={period.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="label">Nom de la période</span>
          <input name="label" className="input" required maxLength={150} defaultValue={period?.label} placeholder="Examens blancs de terminale" />
        </label>
        <label>
          <span className="label">Du</span>
          <input type="date" name="startDate" className="input" required defaultValue={period?.startDate} />
        </label>
        <label>
          <span className="label">Au</span>
          <input type="date" name="endDate" className="input" required defaultValue={period?.endDate} />
        </label>
      </div>
      <fieldset>
        <legend className="label">Effet</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PERIOD_KINDS.map((kind) => (
            <label key={kind} className="flex items-start gap-2 rounded-md border border-slate-300 bg-white p-3 text-sm">
              <input type="radio" name="kind" value={kind} className="mt-1" required defaultChecked={(period?.kind ?? "sensible") === kind} />
              <span>
                <span className="block font-semibold text-slate-900">{PERIOD_KIND_LABELS[kind]}</span>
                <span className="block text-slate-600">
                  {kind === "sensible"
                    ? "Une alerte s'affiche ; l'enseignant peut poursuivre et déposer."
                    : "Le dépôt est empêché, sauf dérogation nominative accordée ci-dessous."}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="label">Motif (affiché aux enseignants)</span>
        <textarea name="reason" className="input" rows={2} required minLength={3} maxLength={1000} defaultValue={period?.reason} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset>
          <legend className="label">Niveaux concernés</legend>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {levels.map((level) => (
              <label key={level.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="levelIds" value={level.id} defaultChecked={period?.levelIds.includes(level.id)} />
                {level.name}
              </label>
            ))}
          </div>
          <p className="hint">Aucune case cochée : toute l&apos;école est concernée.</p>
        </fieldset>
        <fieldset>
          <legend className="label">Types d&apos;action concernés</legend>
          <div className="grid gap-y-1">
            {ACTION_TYPES.map((type) => (
              <label key={type} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="actionTypes" value={type} defaultChecked={period?.actionTypes.includes(type)} />
                {ACTION_TYPE_LABELS[type]}
              </label>
            ))}
          </div>
          <p className="hint">Aucune case cochée : tous les types sont concernés.</p>
        </fieldset>
      </div>
    </div>
  );
}

export default async function CalendarSettingsPage() {
  const actor = await requireAdmin();
  const { periods, refs, directory } = await asActor(actor, async (db) => ({
    periods: await listPeriodsWithExceptions(db, actor),
    refs: await loadReferentials(db, actor),
    directory: await listDirectory(db, actor),
  }));
  const levelName = (id: string) => refs.levels.find((l) => l.id === id)?.name ?? "niveau supprimé";

  return (
    <div className="space-y-6">
      <Card title="Périodes sensibles ou bloquées">
        {periods.length === 0 ? (
          <Empty>Aucune période n&apos;est définie : aucune date n&apos;est signalée ni bloquée.</Empty>
        ) : (
          <ul className="space-y-4">
            {periods.map((period) => (
              <li key={period.id} className="rounded-md border border-slate-200 p-3">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                  {period.label}
                  <Badge tone={period.kind === "bloquee" ? "danger" : "warning"} symbol={period.kind === "bloquee" ? "⊘" : "⚠"}>
                    {PERIOD_KIND_LABELS[period.kind]}
                  </Badge>
                </p>
                <p className="text-sm text-slate-700">
                  {formatPeriod(period.startDate, period.endDate, null, null)} ·{" "}
                  {period.levelIds.length > 0 ? period.levelIds.map(levelName).join(", ") : "toute l'école"} ·{" "}
                  {period.actionTypes.length > 0 ? period.actionTypes.map((t) => ACTION_TYPE_LABELS[t]).join(", ") : "tous les types d'action"}
                </p>
                <p className="text-sm text-slate-700">Motif : {period.reason}</p>

                {period.kind === "bloquee" ? (
                  <div className="mt-3 rounded-md bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">Dérogations nominatives</p>
                    {period.exceptions.length === 0 ? (
                      <p className="text-sm text-slate-600">Aucune dérogation accordée.</p>
                    ) : (
                      <ul className="mt-1 space-y-2">
                        {period.exceptions.map((e) => (
                          <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
                            <span>
                              <span className="font-medium">{e.memberName}</span> — {e.reason}
                              <span className="block text-xs text-slate-600">
                                Accordée par {e.grantedByName} le {formatInstant(e.grantedAt, actor.school.timezone)}
                              </span>
                            </span>
                            <ActionForm action={revokeExceptionAction} hideSuccess>
                              <input type="hidden" name="exceptionId" value={e.id} />
                              <SubmitButton className="btn-ghost text-red-800" confirm={`Retirer la dérogation de ${e.memberName} ?`}>
                                Retirer
                              </SubmitButton>
                            </ActionForm>
                          </li>
                        ))}
                      </ul>
                    )}
                    <ActionForm action={grantExceptionAction} className="mt-3 grid gap-2 sm:grid-cols-5">
                      <input type="hidden" name="periodId" value={period.id} />
                      <label className="sm:col-span-2">
                        <span className="label">Personne</span>
                        <select name="memberId" className="input" required defaultValue="">
                          <option value="" disabled>
                            Choisir
                          </option>
                          {directory.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.displayName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sm:col-span-2">
                        <span className="label">Motif de la dérogation</span>
                        <input name="reason" className="input" required minLength={3} maxLength={1000} />
                      </label>
                      <div className="flex items-end">
                        <SubmitButton className="btn-secondary">Accorder</SubmitButton>
                      </div>
                    </ActionForm>
                    <p className="hint">La dérogation vaut pour les fiches que cette personne organise ou dépose pendant la période. Elle est journalisée et rappelée dans l&apos;historique de chaque dossier concerné.</p>
                  </div>
                ) : null}

                <details className="mt-3">
                  <summary className="link cursor-pointer text-sm">Modifier</summary>
                  <ActionForm action={savePeriodAction} className="mt-3 space-y-3">
                    <PeriodFields period={period} levels={refs.levels} />
                    <SubmitButton>Enregistrer</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deletePeriodAction} className="mt-2">
                    <input type="hidden" name="id" value={period.id} />
                    <SubmitButton className="btn-danger" confirm={`Supprimer la période « ${period.label} » et ses dérogations ?`}>
                      Supprimer
                    </SubmitButton>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Ajouter une période">
        <ActionForm action={savePeriodAction} className="space-y-3">
          <PeriodFields levels={refs.levels} />
          <SubmitButton>Ajouter la période</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
