import { deleteTaskTemplateAction, saveTaskTemplateAction } from "@/app/actions/tasks";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/ui";
import { ACTION_TYPE_LABELS, ACTION_TYPES, ROLE_LABELS, ROLES } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { listTaskTemplates, type TaskTemplateItem } from "@/server/services/tasks";

function TemplateFields({ template }: { template?: TaskTemplateItem }) {
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      {template ? <input type="hidden" name="id" value={template.id} /> : null}
      <label className="sm:col-span-4">
        <span className="label">Intitulé de la tâche</span>
        <input name="title" className="input" required minLength={3} maxLength={200} defaultValue={template?.title} />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Type d&apos;action</span>
        <select name="actionType" className="input" defaultValue={template?.actionType ?? ""}>
          <option value="">Tous les types</option>
          {ACTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-6">
        <span className="label">Précisions</span>
        <textarea name="description" className="input" rows={2} maxLength={1000} defaultValue={template?.description} />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Jours avant le début de l&apos;action</span>
        <input name="daysBefore" type="number" min={0} max={365} className="input" defaultValue={template?.daysBefore ?? ""} />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Rôle suggéré</span>
        <select name="role" className="input" defaultValue={template?.role ?? ""}>
          <option value="">Aucun</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {template ? (
        <label className="flex items-end gap-2 pb-2 text-sm sm:col-span-2">
          <input type="checkbox" name="active" defaultChecked={template.active} /> Modèle actif
        </label>
      ) : null}
    </div>
  );
}

export default async function TaskTemplatesPage() {
  const actor = await requireAdmin();
  const templates = await asActor(actor, (db) => listTaskTemplates(db, actor));
  return (
    <div className="space-y-6">
      <Card title="Modèles de tâches">
        <p className="mb-3 text-sm text-slate-700">
          Les modèles sont proposés à l&apos;équipe d&apos;un projet du type correspondant. Ils ne créent jamais de tâche d&apos;eux-mêmes : chaque
          proposition est relue, adaptée puis acceptée par l&apos;équipe avant toute affectation.
        </p>
        {templates.length === 0 ? (
          <Empty>Aucun modèle de tâche n&apos;est défini.</Empty>
        ) : (
          <ul className="space-y-3">
            {templates.map((template) => (
              <li key={template.id} className="rounded-md border border-slate-200 p-3">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                  {template.title}
                  {template.active ? null : <Badge tone="neutral">Inactif</Badge>}
                </p>
                <p className="text-sm text-slate-700">
                  {template.actionType ? ACTION_TYPE_LABELS[template.actionType] : "Tous les types"}
                  {template.daysBefore !== null ? ` · ${template.daysBefore} jour${template.daysBefore > 1 ? "s" : ""} avant` : ""}
                  {template.role ? ` · rôle suggéré : ${ROLE_LABELS[template.role]}` : ""}
                </p>
                {template.description ? <p className="whitespace-pre-line text-sm text-slate-600">{template.description}</p> : null}
                <details className="mt-2">
                  <summary className="link cursor-pointer text-sm">Modifier</summary>
                  <ActionForm action={saveTaskTemplateAction} className="mt-3 space-y-3">
                    <TemplateFields template={template} />
                    <SubmitButton>Enregistrer</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteTaskTemplateAction} className="mt-2">
                    <input type="hidden" name="id" value={template.id} />
                    <SubmitButton className="btn-danger" confirm={`Supprimer le modèle « ${template.title} » ?`}>
                      Supprimer
                    </SubmitButton>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Ajouter un modèle">
        <ActionForm action={saveTaskTemplateAction} className="space-y-3">
          <TemplateFields />
          <SubmitButton>Ajouter le modèle</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
