import Link from "next/link";
import { deleteTaskAction, taskCommentAction, taskStatusAction, updateTaskAction } from "@/app/actions/tasks";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { formatDateLong, formatInstant } from "@/domain/dates";
import { ROLE_LABELS, TASK_ORIGIN_LABELS, TASK_STATUS_LABELS, type TaskStatus } from "@/domain/referentiel";
import type { TaskItem } from "@/server/services/tasks";

export type MemberOption = { id: string; label: string };

const STATUS_STYLE: Record<TaskStatus, { tone: "neutral" | "info" | "warning" | "success"; symbol: string }> = {
  a_faire: { tone: "neutral", symbol: "○" },
  en_cours: { tone: "info", symbol: "◔" },
  a_verifier: { tone: "warning", symbol: "?" },
  terminee: { tone: "success", symbol: "✓" },
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const style = STATUS_STYLE[status];
  return (
    <Badge tone={style.tone} symbol={style.symbol}>
      {TASK_STATUS_LABELS[status]}
    </Badge>
  );
}

function transitionLabel(from: TaskStatus, to: TaskStatus, hasValidator: boolean): string {
  if (to === "en_cours") return from === "a_faire" ? "Commencer" : from === "a_verifier" ? "Renvoyer à reprendre" : "Rouvrir la tâche";
  if (to === "a_verifier") return "Demander la vérification";
  if (to === "terminee") return from === "a_verifier" ? "Valider : tâche terminée" : hasValidator ? "Terminer" : "Marquer comme terminée";
  return "Remettre « à faire »";
}

/** Champs communs à la création, à la modification et à l'acceptation d'une tâche. */
export function TaskFields({
  members,
  defaults,
  idPrefix,
}: {
  members: MemberOption[];
  defaults?: { title?: string; description?: string; assigneeId?: string | null; validatorId?: string | null; dueDate?: string | null };
  idPrefix: string;
}) {
  return (
    <div className="@container">
      <div className="grid gap-3 @md:grid-cols-6">
        <label className="@md:col-span-6">
          <span className="label">Intitulé</span>
          <input name="title" className="input" required minLength={3} maxLength={200} defaultValue={defaults?.title ?? ""} />
        </label>
        <label className="@md:col-span-6">
          <span className="label">Précisions</span>
          <textarea name="description" className="input" rows={2} maxLength={2000} defaultValue={defaults?.description ?? ""} />
        </label>
        <label className="@md:col-span-2">
          <span className="label">Responsable</span>
          <select name="assigneeId" className="input" defaultValue={defaults?.assigneeId ?? ""} id={`${idPrefix}-responsable`}>
            <option value="">À désigner</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="@md:col-span-2">
          <span className="label">Échéance</span>
          <input type="date" name="dueDate" className="input" defaultValue={defaults?.dueDate ?? ""} />
        </label>
        <label className="@md:col-span-2">
          <span className="label">Validateur (si nécessaire)</span>
          <select name="validatorId" className="input" defaultValue={defaults?.validatorId ?? ""}>
            <option value="">Aucun</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function TaskCard({
  task,
  timezone,
  members,
  project,
}: {
  task: TaskItem;
  timezone: string;
  /** Fourni à l'équipe du projet pour modifier la tâche. */
  members?: MemberOption[];
  /** Vue personnelle : rappelle le projet concerné. */
  project?: { period: string; canOpen: boolean };
}) {
  const hasValidator = task.validatorId !== null;
  return (
    <li id={`tache-${task.id}`} className={`rounded-md border bg-white p-4 ${task.late ? "border-red-300" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-base font-semibold text-slate-900">{task.title}</p>
          {project ? (
            <p className="text-sm text-slate-700">
              {project.canOpen ? (
                <Link href={`/fiches/${task.projectId}/taches`} className="link">
                  {task.projectTitle}
                </Link>
              ) : (
                <span className="font-medium">{task.projectTitle}</span>
              )}
              {project.period ? ` · ${project.period}` : ""}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {task.late ? (
            <Badge tone="danger" symbol="!">
              En retard
            </Badge>
          ) : null}
          <TaskStatusBadge status={task.status} />
        </div>
      </div>
      {task.description ? <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{task.description}</p> : null}
      <p className="mt-2 text-sm text-slate-700">
        <span className="font-semibold">Responsable :</span>{" "}
        {task.assigneeName ?? (task.suggestedRole ? `à désigner (rôle suggéré : ${ROLE_LABELS[task.suggestedRole]})` : "à désigner")}
        {" · "}
        <span className="font-semibold">Échéance :</span> {task.dueDate ? formatDateLong(task.dueDate) : "non fixée"}
        {task.validatorName ? (
          <>
            {" · "}
            <span className="font-semibold">Validateur :</span> {task.validatorName}
          </>
        ) : null}
      </p>
      <p className="text-xs text-slate-500">
        {TASK_ORIGIN_LABELS[task.origin]} · créée par {task.createdByName}
        {task.completedAt ? ` · terminée le ${formatInstant(task.completedAt, timezone)}` : ""}
      </p>

      {task.transitions.length > 0 ? (
        <ActionForm action={taskStatusAction} className="mt-3" hideSuccess>
          <input type="hidden" name="taskId" value={task.id} />
          <input type="hidden" name="projectId" value={task.projectId} />
          <div className="flex flex-wrap gap-2">
            {task.transitions.map((to) => (
              <SubmitButton key={to} name="status" value={to} className={to === "terminee" || to === "a_verifier" ? "btn-primary" : "btn-secondary"}>
                {transitionLabel(task.status, to, hasValidator)}
              </SubmitButton>
            ))}
          </div>
        </ActionForm>
      ) : null}

      {task.comments.length > 0 || task.canComment ? (
        <details className="mt-3" open={task.comments.length > 0 && task.status !== "terminee"}>
          <summary className="cursor-pointer text-sm font-medium text-slate-800">
            Commentaires ({task.comments.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {task.comments.map((c) => (
              <li key={c.id} className="rounded-md bg-slate-50 px-3 py-2 text-sm">
                <p className="text-xs text-slate-600">
                  {c.authorName} · {formatInstant(c.createdAt, timezone)}
                </p>
                <p className="whitespace-pre-line text-slate-900">{c.body}</p>
              </li>
            ))}
          </ul>
          {task.canComment ? (
            <ActionForm action={taskCommentAction} hideSuccess className="mt-2">
              <input type="hidden" name="taskId" value={task.id} />
              <input type="hidden" name="projectId" value={task.projectId} />
              <label className="block">
                <span className="sr-only">Nouveau commentaire</span>
                <textarea name="body" className="input" rows={2} required minLength={2} maxLength={2000} placeholder="Ajouter un commentaire" />
              </label>
              <div className="mt-2">
                <SubmitButton className="btn-secondary">Commenter</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
        </details>
      ) : null}

      {task.who.manager && members ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-800">Modifier la tâche</summary>
          <ActionForm action={updateTaskAction} className="mt-2 space-y-3">
            <input type="hidden" name="taskId" value={task.id} />
            <input type="hidden" name="projectId" value={task.projectId} />
            <TaskFields members={members} idPrefix={`t-${task.id}`} defaults={task} />
            <SubmitButton className="btn-secondary">Enregistrer la tâche</SubmitButton>
          </ActionForm>
          <ActionForm action={deleteTaskAction} className="mt-2" hideSuccess>
            <input type="hidden" name="taskId" value={task.id} />
            <input type="hidden" name="projectId" value={task.projectId} />
            <SubmitButton className="btn-ghost text-red-800" confirm="Supprimer définitivement cette tâche et ses commentaires ?">
              Supprimer la tâche
            </SubmitButton>
          </ActionForm>
        </details>
      ) : null}
    </li>
  );
}

export function TaskProgressBar({ progress }: { progress: { total: number; done: number; late: number; percent: number } }) {
  if (progress.total === 0) return null;
  return (
    <div>
      <p className="text-sm text-slate-800">
        <span className="font-semibold">
          {progress.done} tâche{progress.done > 1 ? "s" : ""} terminée{progress.done > 1 ? "s" : ""} sur {progress.total}
        </span>{" "}
        ({progress.percent} %)
        {progress.late > 0 ? (
          <span className="font-semibold text-red-800">
            {" "}
            · {progress.late} en retard
          </span>
        ) : null}
      </p>
      <progress className="progress mt-2" value={progress.done} max={progress.total} aria-label="Progression des tâches" />
    </div>
  );
}
