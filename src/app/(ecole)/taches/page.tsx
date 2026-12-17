import { TaskCard } from "@/components/task-card";
import { Card, Empty, PageHeader } from "@/components/ui";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listMyTasks } from "@/server/services/tasks";

export default async function MyTasksPage() {
  const actor = await requireActor();
  const tasks = await asActor(actor, (db) => listMyTasks(db, actor));
  const tz = actor.school.timezone;
  const toVerify = tasks.filter((t) => t.who.validator && t.status === "a_verifier");
  const mine = tasks.filter((t) => t.who.assignee && t.status !== "terminee");
  const waiting = tasks.filter((t) => t.who.validator && !t.who.assignee && t.status !== "a_verifier" && t.status !== "terminee");
  const done = tasks.filter((t) => t.status === "terminee");
  const late = mine.filter((t) => t.late).length;
  const card = (t: (typeof tasks)[number]) => <TaskCard key={t.id} task={t} timezone={tz} project={{ period: t.projectPeriod, canOpen: t.canOpenProject }} />;

  return (
    <>
      <PageHeader
        title="Mes tâches"
        subtitle={
          tasks.length === 0
            ? "Les tâches qui vous sont confiées, toutes actions confondues."
            : `${mine.length} à réaliser${late > 0 ? `, dont ${late} en retard` : ""} · ${toVerify.length} à vérifier`
        }
      />
      {tasks.length === 0 ? (
        <Empty>Aucune tâche ne vous est confiée pour le moment.</Empty>
      ) : (
        <div className="space-y-6">
          {toVerify.length > 0 ? (
            <Card title={`À vérifier (${toVerify.length})`}>
              <ul className="space-y-3">{toVerify.map(card)}</ul>
            </Card>
          ) : null}
          <Card title={`À réaliser (${mine.length})`}>
            {mine.length === 0 ? <Empty>Vous n&apos;avez aucune tâche en attente.</Empty> : <ul className="space-y-3">{mine.map(card)}</ul>}
          </Card>
          {waiting.length > 0 ? (
            <Card title={`Tâches que vous vérifierez (${waiting.length})`}>
              <ul className="space-y-3">{waiting.map(card)}</ul>
            </Card>
          ) : null}
          {done.length > 0 ? (
            <details className="card p-4">
              <summary className="cursor-pointer text-base font-semibold text-slate-900">Terminées ({done.length})</summary>
              <ul className="mt-3 space-y-3">{done.map(card)}</ul>
            </details>
          ) : null}
        </div>
      )}
    </>
  );
}
