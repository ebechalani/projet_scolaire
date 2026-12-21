import Link from "next/link";
import { duplicateProjectAction } from "@/app/actions/archives";
import { cancelAction, deleteDraftAction, deleteProjectAction, realizeAction, revisionAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConflictList, MissingList, PeriodList } from "@/components/dossier-alerts";
import { TaskProgressBar } from "@/components/task-card";
import { Alert, Card, DefinitionList, Field } from "@/components/ui";
import { formatAmount } from "@/domain/budget";
import { formatInstant, formatPeriod } from "@/domain/dates";
import { effectiveEndDate, fieldLabel } from "@/domain/fiche";
import { datePendingText } from "@/domain/fiche-lecture";
import { ACTION_TYPE_LABELS, BUDGET_STATUS_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { aiConfig } from "@/server/env";
import { listDocuments } from "@/server/services/documents";
import { listProjectTasks } from "@/server/services/tasks";

export default async function SynthesisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, dossier } = await loadDossier(id);
  const { core, fiche, classNames, budget } = dossier.project;
  const { access } = dossier;
  const tz = actor.school.timezone;
  const closed = ["refusee", "realisee", "annulee"].includes(core.status);
  const canCancel = !closed && (access.isTeam || hasRole(actor, "chef_etablissement"));
  const budgetText =
    fiche.budgetStatus === "chiffre"
      ? budget.totals.map((t) => `${formatAmount(t.totalCents, t.currency)} (école ${formatAmount(t.schoolCents, t.currency)}, familles ${formatAmount(t.familiesCents, t.currency)})`).join("\n") || "Aucune ligne saisie"
      : BUDGET_STATUS_LABELS[fiche.budgetStatus];
  const { tasks, documents, eventLabel } = await asActor(actor, async (db) => ({
    tasks: await listProjectTasks(db, actor, id),
    documents: await listDocuments(db, actor, id),
    eventLabel: fiche.eventId
      ? ((await db.maybeOne<{ label: string }>("select label from ref_items where school_id = $1 and id = $2", [actor.schoolId, fiche.eventId]))?.label ?? null)
      : null,
  }));
  const toReview = documents.filter((d) => d.needsReview || d.findings.some((f) => f.level === "contradiction")).length;
  const aiEnabled = aiConfig().provider !== "aucun";
  const lastDecision = [...dossier.steps].reverse().find((s) => s.versionNo === core.currentVersion && (s.status === "complements" || s.status === "refusee"));

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {core.status === "a_completer" && lastDecision ? (
          <Alert tone="warning" title={`Compléments demandés par ${lastDecision.decidedByName ?? "le responsable"}`}>
            <p className="whitespace-pre-line">{lastDecision.comment}</p>
            {access.canEdit ? (
              <p>
                <Link href={`/fiches/${id}/fiche`} className="link">
                  Corriger la fiche puis la redéposer
                </Link>
              </p>
            ) : null}
          </Alert>
        ) : null}
        {core.status === "refusee" && lastDecision ? (
          <Alert tone="danger" title={`Demande refusée par ${lastDecision.decidedByName ?? "le responsable"}`}>
            <p className="whitespace-pre-line">Motif : {lastDecision.comment}</p>
          </Alert>
        ) : null}
        {fiche.datePending && !["brouillon", "refusee", "annulee"].includes(core.status) ? (
          <Alert tone="warning" title="Date à confirmer : validation de principe">
            <p>
              La date de cette action n&apos;est pas encore fixée{fiche.datePendingNote.trim() ? ` (période envisagée : ${fiche.datePendingNote.trim()})` : ""}. Les visas
              portent sur le principe de l&apos;action. Une fois la date arrêtée, l&apos;équipe ouvre une révision pour la saisir : la fiche repasse alors par le
              circuit de validation, et l&apos;action n&apos;apparaît au calendrier qu&apos;à ce moment-là.
            </p>
          </Alert>
        ) : null}
        {core.status === "en_revision" ? (
          <Alert tone="warning" title="Révision en cours">
            <p>La version {core.currentVersion} validée reste consultable. Motif de la révision : {core.revisionReason}</p>
            <p>Après modification, la fiche devra être redéposée et repassera par le circuit de validation.</p>
          </Alert>
        ) : null}
        {core.status === "annulee" ? (
          <Alert tone="danger" title="Action annulée">
            <p>Motif : {core.closedReason}</p>
          </Alert>
        ) : null}
        <MissingList projectId={id} missing={dossier.missing} />
        {dossier.warnings.map((w) => (
          <Alert key={w} tone="info">
            <p>{w}</p>
          </Alert>
        ))}
        <PeriodList periods={dossier.periods} />
        <ConflictList conflicts={dossier.conflicts} />
        {toReview > 0 ? (
          <Alert tone="warning" title={`${toReview} document${toReview > 1 ? "s" : ""} à revérifier`}>
            <p>
              La fiche et {toReview > 1 ? "des documents du dossier" : "un document du dossier"} ne concordent plus.{" "}
              <Link href={`/fiches/${id}/documents?verification=1#verification`} className="link">
                Voir le détail de la vérification
              </Link>
            </p>
          </Alert>
        ) : null}

        <Card
          title="L'essentiel"
          actions={
            <div className="flex flex-wrap gap-2">
              <a href={`/api/fiches/${id}/export?format=docx`} className="btn-secondary" download>
                Exporter en Word
              </a>
              <a href={`/api/fiches/${id}/export?format=pdf`} className="btn-secondary" download>
                Exporter en PDF
              </a>
              {access.canEdit ? (
                <Link href={`/fiches/${id}/fiche`} className="btn-primary">
                  {core.status === "brouillon" ? "Reprendre la fiche" : "Modifier la fiche"}
                </Link>
              ) : null}
            </div>
          }
        >
          <DefinitionList
            items={[
              { term: "Type d'action", value: fiche.actionType ? ACTION_TYPE_LABELS[fiche.actionType] : "" },
              { term: "Organisateur", value: core.organizerName },
              { term: "Date et horaires", value: fiche.datePending ? datePendingText(fiche) : formatPeriod(fiche.startDate, effectiveEndDate(fiche), fiche.startTime, fiche.endTime) },
              ...(eventLabel ? [{ term: "Événement", value: <Link href={`/evenements/${fiche.eventId}`} className="link">{eventLabel}</Link> }] : []),
              { term: fieldLabel("location", fiche.actionType), value: fiche.location },
              { term: "Classes et groupes", value: [classNames.join(", "), fiche.groupes].filter(Boolean).join("\n") },
              { term: "Effectif prévisionnel", value: fiche.headcount !== null ? `${fiche.headcount} élèves` : "" },
              { term: "Budget", value: budgetText },
              { term: "Version", value: core.currentVersion > 0 ? `Version ${core.currentVersion}${core.firstSubmittedAt ? `, premier dépôt le ${formatInstant(core.firstSubmittedAt, tz)}` : ""}` : "Jamais déposée" },
            ]}
          />
          {fiche.objectifs ? (
            <div className="mt-4">
              <h3 className="eyebrow">Objectifs de l&apos;action</h3>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-900">{fiche.objectifs}</p>
            </div>
          ) : null}
        </Card>

        <Card
          title="Dernières étapes"
          actions={
            <Link href={`/fiches/${id}/validations`} className="link text-sm">
              Voir tout l&apos;historique
            </Link>
          }
        >
          <ol className="relative space-y-4 border-l border-slate-200 pl-5 text-sm">
            {dossier.events.slice(0, 5).map((e) => (
              <li key={e.id} className="relative">
                <span aria-hidden="true" className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand ring-1 ring-brand-tint" />
                <p className="text-xs text-slate-500">
                  {formatInstant(e.createdAt, tz)} · {e.actorName}
                </p>
                <p className="mt-0.5 text-slate-800">{e.message}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="space-y-6">
        {access.isTeam && !core.archivedAt && !["refusee", "annulee"].includes(core.status) ? (
          <Card title="Agent du dossier">
            <ul className="space-y-3 text-sm">
              <li>
                <Link href={`/fiches/${id}/documents#rediger`} className="btn-secondary w-full justify-center">
                  Préparer un document
                </Link>
                <p className="hint">Circulaire, message court, note au personnel ou programme.</p>
              </li>
              <li>
                <Link href={`/fiches/${id}/taches?proposer=agent#propositions`} className="btn-secondary w-full justify-center">
                  Préparer la liste de contrôle
                </Link>
                <p className="hint">Les tâches sont déduites de la fiche. À relire : rien n&apos;est attribué sans votre accord.</p>
              </li>
              <li>
                <Link href={`/fiches/${id}/documents?verification=1#verification`} className="btn-secondary w-full justify-center">
                  Vérifier le dossier
                </Link>
                <p className="hint">Compare la fiche et les documents : dates, horaires, classes, lieu, tarif.</p>
              </li>
            </ul>
            <p className="hint mt-3">
              {aiEnabled
                ? "Chaque commande propose un résultat modifiable et attend votre accord. La vérification est un contrôle automatique, sans IA."
                : "Aucun fournisseur d'IA n'est configuré sur ce serveur : les propositions sont établies sans IA, à partir des gabarits et des règles de l'application."}
            </p>
          </Card>
        ) : null}

        {tasks.tasks.length > 0 ? (
          <Card
            title="Liste de contrôle"
            actions={
              <Link href={`/fiches/${id}/taches`} className="link text-sm">
                Voir la liste
              </Link>
            }
          >
            <TaskProgressBar progress={tasks.progress} />
          </Card>
        ) : null}

        {access.isTeam && core.status === "validee" ? (
          <Card title="Après la validation">
            <div className="space-y-5">
              <ActionForm action={realizeAction}>
                <input type="hidden" name="projectId" value={id} />
                <p className="mb-2 text-sm text-slate-700">Une fois l&apos;action réellement menée, confirmez-le : une date passée ne suffit pas.</p>
                <SubmitButton confirm="Confirmer que l'action a bien eu lieu ?">Confirmer la réalisation</SubmitButton>
              </ActionForm>
              <ActionForm action={revisionAction} className="border-t border-slate-200 pt-4">
                <input type="hidden" name="projectId" value={id} />
                <Field label="Réviser la fiche validée" htmlFor="revision-reason" hint="La fiche redeviendra modifiable et devra repasser par le circuit. La version validée reste consultable.">
                  <textarea id="revision-reason" name="reason" rows={2} className="input" placeholder="Motif de la révision" required minLength={5} />
                </Field>
                <div className="mt-2">
                  <SubmitButton className="btn-secondary">Ouvrir une révision</SubmitButton>
                </div>
              </ActionForm>
            </div>
          </Card>
        ) : null}

        {canCancel && core.status !== "brouillon" ? (
          <Card title="Annuler l'action">
            <ActionForm action={cancelAction}>
              <input type="hidden" name="projectId" value={id} />
              <Field label="Motif de l'annulation" htmlFor="cancel-reason" required>
                <textarea id="cancel-reason" name="reason" rows={2} className="input" required minLength={5} />
              </Field>
              <div className="mt-2">
                <SubmitButton className="btn-danger" confirm="Annuler définitivement cette action ?">
                  Annuler l&apos;action
                </SubmitButton>
              </div>
            </ActionForm>
          </Card>
        ) : null}

        {access.isOrganizer && core.status === "brouillon" && core.currentVersion === 0 ? (
          <Card title="Supprimer le brouillon">
            <ActionForm action={deleteDraftAction}>
              <input type="hidden" name="projectId" value={id} />
              <p className="mb-2 text-sm text-slate-700">Un brouillon jamais déposé peut être supprimé par son organisateur.</p>
              <SubmitButton className="btn-danger" confirm="Supprimer définitivement ce brouillon ?">
                Supprimer le brouillon
              </SubmitButton>
            </ActionForm>
          </Card>
        ) : null}

        {hasRole(actor, "enseignant") && core.currentVersion > 0 ? (
          <Card title="Dupliquer ce projet">
            <ActionForm action={duplicateProjectAction}>
              <input type="hidden" name="projectId" value={id} />
              <p className="mb-2 text-sm text-slate-700">
                Crée un brouillon à votre nom avec le contenu de cette fiche. Les visas, les dates, les tâches terminées, les pièces, les documents, le bilan et les médias ne
                sont pas repris.
              </p>
              <SubmitButton className="btn-secondary" confirm="Créer un nouveau brouillon à partir de cette fiche ?">
                Dupliquer ce projet
              </SubmitButton>
            </ActionForm>
          </Card>
        ) : null}

        {hasRole(actor, "admin") && !(access.isOrganizer && core.status === "brouillon" && core.currentVersion === 0) ? (
          <Card title="Supprimer définitivement">
            <ActionForm action={deleteProjectAction}>
              <input type="hidden" name="projectId" value={id} />
              <input type="hidden" name="from" value="dossier" />
              <p className="mb-3 text-sm text-slate-700">
                Réservé à l&apos;administration. Tout le dossier disparaît : versions, visas, budget, pièces, documents, tâches, bilan et médias.
                Pour une action qui n&apos;aura pas lieu, préférez « Annuler l&apos;action », qui en garde la trace.
              </p>
              <Field label="Motif de la suppression" htmlFor="delete-reason" required hint="Consigné au journal de l'établissement et transmis à l'organisateur.">
                <textarea id="delete-reason" name="reason" rows={2} className="input" required minLength={5} maxLength={500} />
              </Field>
              <div className="mt-2">
                <SubmitButton className="btn-danger" confirm="Supprimer définitivement cette fiche et tout son dossier ? Cette opération est irréversible.">
                  Supprimer la fiche
                </SubmitButton>
              </div>
            </ActionForm>
          </Card>
        ) : null}

      </div>
    </div>
  );
}
