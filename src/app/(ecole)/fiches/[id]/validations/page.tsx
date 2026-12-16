import Link from "next/link";
import { decideStepAction, remindAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Card, Empty, Field, StatusBadge } from "@/components/ui";
import { CIRCUIT_MODE_LABELS } from "@/domain/circuit";
import { formatInstant } from "@/domain/dates";
import { ROLE_LABELS, STEP_STATUS_LABELS } from "@/domain/referentiel";
import { loadDossier } from "@/server/dossier";
import type { Step } from "@/server/services/workflow";

function StepLine({ step, tz, current }: { step: Step; tz: string; current: boolean }) {
  const who = step.memberName ?? (step.role ? ROLE_LABELS[step.role] : "—");
  return (
    <li className={`rounded-md border px-3 py-2 ${current ? "border-brand bg-white" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">
          {step.position}. {step.label} <span className="font-normal text-slate-600">— {who}</span>
        </p>
        <StatusBadge label={STEP_STATUS_LABELS[step.status]} />
      </div>
      <div className="mt-1 space-y-0.5 text-xs text-slate-600">
        {step.carried ? <p>Visa repris de la version précédente (les éléments déterminants n&apos;ont pas changé).</p> : null}
        {step.status === "recue" && step.activatedAt ? <p>Reçue le {formatInstant(step.activatedAt, tz)}, pas encore ouverte.</p> : null}
        {step.openedAt ? (
          <p>
            Ouverte le {formatInstant(step.openedAt, tz)}
            {step.openedByName ? ` par ${step.openedByName}` : ""}.
          </p>
        ) : null}
        {step.decidedAt ? (
          <p>
            Décision le {formatInstant(step.decidedAt, tz)} par {step.decidedByName ?? "—"}
            {step.decidedRole ? ` (${step.decidedRole})` : ""}.
          </p>
        ) : null}
        {step.reminderCount > 0 && step.lastReminderAt ? (
          <p>
            {step.reminderCount} relance{step.reminderCount > 1 ? "s" : ""}, la dernière le {formatInstant(step.lastReminderAt, tz)}.
          </p>
        ) : null}
      </div>
      {step.comment ? <p className="mt-2 whitespace-pre-line rounded bg-white px-2 py-1.5 text-sm text-slate-900">« {step.comment} »</p> : null}
    </li>
  );
}

export default async function ValidationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { core } = dossier.project;
  const tz = actor.school.timezone;
  const versions = [...dossier.versions].reverse();
  const current = dossier.current;
  const currentVersion = versions.find((v) => v.versionNo === core.currentVersion);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {core.currentVersion === 0 ? (
          <Empty>Cette fiche n&apos;a pas encore été déposée : le circuit de validation sera déterminé au moment du dépôt.</Empty>
        ) : null}

        {current?.canDecide ? (
          <Card title={`Votre décision — ${current.step.label}`}>
            {currentVersion?.circuit.mode === "examen_explicite" ? (
              <div className="mb-3">
                <Alert tone="warning" title="Examen explicite requis">
                  <p>Aucune règle automatique n&apos;a pu être appliquée à ce dossier : votre décision doit être motivée par un commentaire.</p>
                </Alert>
              </div>
            ) : null}
            <ActionForm action={decideStepAction} className="space-y-3">
              <input type="hidden" name="projectId" value={id} />
              <input type="hidden" name="stepId" value={current.step.id} />
              <input type="hidden" name="versionNo" value={core.currentVersion} />
              <p className="text-sm text-slate-700">
                Vous examinez la <strong>version {core.currentVersion}</strong> de la fiche.{" "}
                <Link className="link" href={`/fiches/${id}/fiche`}>
                  Relire la fiche
                </Link>
              </p>
              <Field
                label="Commentaire"
                htmlFor="comment"
                hint="Obligatoire pour demander des compléments ou refuser. L'équipe du projet lira ce texte."
              >
                <textarea id="comment" name="comment" rows={3} className="input" maxLength={4000} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton name="decision" value="valider">
                  Valider
                </SubmitButton>
                <SubmitButton name="decision" value="complements" className="btn-secondary">
                  Demander des compléments
                </SubmitButton>
                <SubmitButton name="decision" value="refuser" className="btn-danger" confirm="Refuser cette demande ? Le dossier sera clos.">
                  Refuser
                </SubmitButton>
              </div>
            </ActionForm>
          </Card>
        ) : null}
        {current?.blockedReason ? (
          <Alert tone="warning" title="Vous ne pouvez pas décider de cette étape">
            <p>{current.blockedReason}</p>
          </Alert>
        ) : null}
        {current && current.approvers.length === 0 ? (
          <Alert tone="danger" title="Circuit bloqué">
            <p>
              Personne n&apos;est actuellement habilité à traiter l&apos;étape « {current.step.label} ». L&apos;administrateur local doit attribuer ce
              rôle à une personne qui ne fait pas partie de l&apos;équipe du projet.
            </p>
          </Alert>
        ) : null}

        {versions.map((version) => {
          const steps = dossier.steps.filter((s) => s.versionNo === version.versionNo);
          const isCurrent = version.versionNo === core.currentVersion;
          return (
            <Card
              key={version.versionNo}
              title={`Version ${version.versionNo}${isCurrent ? " — version en cours" : ""}`}
              actions={
                <Link href={`/fiches/${id}/versions/${version.versionNo}`} className="btn-secondary">
                  Consulter cette version
                </Link>
              }
            >
              <p className="text-sm text-slate-700">
                Déposée le {formatInstant(version.submittedAt, tz)} par {version.submittedByName}.
              </p>
              <div className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-sm">
                <p className="font-semibold text-slate-900">
                  {CIRCUIT_MODE_LABELS[version.circuit.mode]}
                  {version.circuit.ruleName ? ` : ${version.circuit.ruleName}` : ""}
                </p>
                <ul className="mt-1 list-disc pl-5 text-slate-700">
                  {version.circuit.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
              <ol className="mt-3 space-y-2">
                {steps.map((step) => (
                  <StepLine key={step.id} step={step} tz={tz} current={isCurrent && current?.step.id === step.id} />
                ))}
              </ol>
            </Card>
          );
        })}
      </div>

      <div className="space-y-6">
        {current ? (
          <Card title="Qui doit agir">
            <p className="text-sm text-slate-900">
              <span className="font-semibold">{current.step.label}</span>
              <br />
              {current.approvers.length > 0 ? current.approvers.join(", ") : "Personne n'est habilité pour le moment."}
            </p>
            <p className="mt-1 text-xs text-slate-600">{STEP_STATUS_LABELS[current.step.status]}</p>
            {current.reminder ? (
              <div className="mt-4 border-t border-slate-200 pt-3">
                {current.reminder.allowed ? (
                  <ActionForm action={remindAction}>
                    <input type="hidden" name="projectId" value={id} />
                    <SubmitButton className="btn-secondary">Relancer le responsable</SubmitButton>
                    <p className="hint">Envoie une notification interne aux personnes habilitées.</p>
                  </ActionForm>
                ) : (
                  <p className="text-sm text-slate-700">
                    Relance possible à partir du {formatInstant(current.reminder.availableAt, tz)} (délai fixé par l&apos;établissement :{" "}
                    {actor.school.reminderDelayDays} jour{actor.school.reminderDelayDays > 1 ? "s" : ""}).
                  </p>
                )}
              </div>
            ) : null}
          </Card>
        ) : null}

        <Card title="Historique du dossier">
          <ol className="space-y-3 text-sm">
            {dossier.events.map((e) => (
              <li key={e.id} className="border-l-2 border-slate-300 pl-3">
                <p className="text-xs text-slate-500">
                  {formatInstant(e.createdAt, tz)}
                  {e.versionNo ? ` · version ${e.versionNo}` : ""}
                </p>
                <p className="whitespace-pre-line text-slate-900">{e.message}</p>
                <p className="text-xs text-slate-600">
                  {e.actorName}
                  {e.actorRole ? ` (${e.actorRole})` : ""}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
