import Link from "next/link";
import { Card, Empty, PageHeader, StatusBadge } from "@/components/ui";
import { ACTION_TYPE_LABELS } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { countViews, LIST_VIEW_LABELS, listProjects, type ListView } from "@/server/services/projects";

export const metadata = { title: "Fiches action" };

const VIEWS: ListView[] = ["mes-fiches", "a-valider", "en-cours", "a-completer", "validees", "toutes"];

export default async function FichesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const requested = typeof params.vue === "string" ? (params.vue as ListView) : null;
  const view: ListView = requested && VIEWS.includes(requested) ? requested : hasRole(actor, "enseignant") ? "mes-fiches" : "toutes";
  const search = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const { counts, items } = await asActor(actor, async (db) => ({
    counts: await countViews(db, actor),
    items: await listProjects(db, actor, view, { search }),
  }));

  return (
    <>
      <PageHeader
        title="Fiches action"
        subtitle="Chaque ligne indique où en est le dossier, qui doit agir et ce qui reste à faire."
        actions={
          hasRole(actor, "enseignant") ? (
            <Link href="/fiches/nouvelle" className="btn-primary">
              Nouvelle fiche action
            </Link>
          ) : null
        }
      />
      <nav aria-label="Listes de fiches" className="mb-4 flex flex-wrap gap-2">
        {VIEWS.map((v) => {
          const active = v === view;
          return (
            <Link
              key={v}
              href={`/fiches?vue=${v}`}
              aria-current={active ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${active ? "border-brand bg-brand text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
            >
              {LIST_VIEW_LABELS[v]}
              {v !== "toutes" ? <span className="ml-1.5 font-bold">{counts[v]}</span> : null}
            </Link>
          );
        })}
      </nav>
      <Card
        title={LIST_VIEW_LABELS[view]}
        actions={
          <form className="flex gap-2" action="/fiches">
            <input type="hidden" name="vue" value={view} />
            <label className="sr-only" htmlFor="q">
              Rechercher par intitulé
            </label>
            <input id="q" name="q" defaultValue={search} placeholder="Rechercher un intitulé" className="input w-56" />
            <button type="submit" className="btn-secondary">
              Rechercher
            </button>
          </form>
        }
      >
        {items.length === 0 ? (
          <Empty>{search ? "Aucune fiche ne correspond à cette recherche." : "Aucune fiche dans cette liste."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Date et public</th>
                  <th className="py-2 pr-4">Statut</th>
                  <th className="py-2 pr-4">Prochaine action</th>
                  <th className="py-2">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((p) => (
                  <tr key={p.id} className="align-top">
                    <td className="py-3 pr-4">
                      <Link href={`/fiches/${p.id}`} prefetch={false} className="link">
                        {p.title || "(sans titre)"}
                      </Link>
                      <p className="text-xs text-slate-600">
                        {p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "Type à préciser"} · {p.organizerName}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      {p.period || <span className="text-slate-500">Date à préciser</span>}
                      {p.classNames.length > 0 ? <p className="text-xs text-slate-600">{p.classNames.join(", ")}</p> : null}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge label={p.statusLabel} />
                    </td>
                    <td className="py-3 pr-4">{p.nextAction}</td>
                    <td className="py-3">{p.responsible}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
