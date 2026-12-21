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
      <nav aria-label="Listes de fiches" className="mb-5 flex flex-wrap gap-2">
        {VIEWS.map((v) => {
          const active = v === view;
          return (
            <Link
              key={v}
              href={`/fiches?vue=${v}`}
              aria-current={active ? "page" : undefined}
              className={`pill ${active ? "pill-active" : ""}`}
            >
              {LIST_VIEW_LABELS[v]}
              {v !== "toutes" ? (
                <span className={`rounded-full px-1.5 text-xs font-bold leading-5 ${active ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}>{counts[v]}</span>
              ) : null}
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
            <table className="data-table w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr>
                  <th className="w-[30%] pr-4">Action</th>
                  <th className="pr-4">Date et public</th>
                  <th className="pr-4">Statut</th>
                  <th className="pr-4">Prochaine action</th>
                  <th>Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((p) => (
                  <tr key={p.id} className="align-top">
                    <td className="py-3 pr-4">
                      <Link href={`/fiches/${p.id}`} prefetch={false} className="row-link">
                        {p.title || "(sans titre)"}
                      </Link>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {p.actionType ? ACTION_TYPE_LABELS[p.actionType] : "Type à préciser"} · {p.organizerName}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      {p.period || <span className="text-slate-500">Date à préciser</span>}
                      {p.classNames.length > 0 ? <p className="mt-0.5 text-xs text-slate-600">{p.classNames.join(", ")}</p> : null}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge label={p.statusLabel} />
                    </td>
                    <td className="py-3 pr-4 text-slate-700">{p.nextAction}</td>
                    <td className="whitespace-nowrap py-3 text-slate-700">{p.responsible}</td>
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
