import { createTaskAction } from "@/app/actions/tasks";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TaskCard, TaskFields, TaskProgressBar } from "@/components/task-card";
import { TaskProposals } from "@/components/task-proposals";
import { Alert, Card, Empty } from "@/components/ui";
import { ROLE_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { listDirectory } from "@/server/services/members";
import { listProjectTasks, listTaskTemplates } from "@/server/services/tasks";

export default async function TasksPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const autoStart = (await searchParams).proposer === "agent";
  const { actor, dossier } = await loadDossier(id);
  const { data, directory, templates } = await asActor(actor, async (db) => ({
    data: await listProjectTasks(db, actor, id),
    directory: await listDirectory(db, actor),
    templates: await listTaskTemplates(db, actor, { activeOnly: true }),
  }));
  const { tasks, progress, canManage } = data;
  const closed = dossier.project.core.archivedAt !== null || ["refusee", "annulee"].includes(dossier.project.core.status);
  const members = directory.map((m) => ({ id: m.id, label: `${m.displayName} — ${m.roles.map((r) => ROLE_LABELS[r]).join(", ")}`, roles: m.roles }));
  const open = tasks.filter((t) => t.status !== "terminee");
  const done = tasks.filter((t) => t.status === "terminee");

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card title="Tâches du projet">
          {tasks.length === 0 ? (
            <Empty>
              Aucune tâche pour ce projet.{canManage && !closed ? " Ajoutez-en une à la main ou demandez des propositions." : ""}
            </Empty>
          ) : (
            <div className="space-y-4">
              <TaskProgressBar progress={progress} />
              <ul className="space-y-3">
                {open.map((t) => (
                  <TaskCard key={t.id} task={t} timezone={actor.school.timezone} members={canManage ? members : undefined} />
                ))}
              </ul>
              {done.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-slate-800">Tâches terminées ({done.length})</summary>
                  <ul className="mt-3 space-y-3">
                    {done.map((t) => (
                      <TaskCard key={t.id} task={t} timezone={actor.school.timezone} members={canManage ? members : undefined} />
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-6">
        {canManage && !closed ? (
          <>
            <Card id="propositions" title="Propositions de tâches">
              <TaskProposals projectId={id} members={members} hasTemplates={templates.length > 0} autoStart={autoStart} />
            </Card>
            <Card title="Ajouter une tâche">
              <ActionForm action={createTaskAction} className="space-y-3">
                <input type="hidden" name="projectId" value={id} />
                <TaskFields members={members} idPrefix="nouvelle" />
                <SubmitButton>Ajouter la tâche</SubmitButton>
                <p className="hint">Le responsable désigné est prévenu dans l&apos;application dès l&apos;ajout.</p>
              </ActionForm>
            </Card>
          </>
        ) : (
          <Alert tone="neutral" title="Lecture seule">
            <p>
              {closed
                ? "Ce dossier est clos : la liste des tâches n'est plus modifiable."
                : "Seule l'équipe du projet crée et affecte les tâches. Le responsable et le validateur d'une tâche en font avancer l'état."}
            </p>
          </Alert>
        )}
      </div>
    </div>
  );
}
