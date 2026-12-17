import Link from "next/link";
import { MediaCard } from "@/components/media-card";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { MEDIA_KIND_LABELS, MEDIA_KINDS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { listLibrary } from "@/server/services/media";
import { loadReferentials } from "@/server/services/referentials";

export const metadata = { title: "Médiathèque" };

export default async function LibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const filters = { q: get("q").slice(0, 80), kind: get("nature"), rights: get("diffusion"), yearId: get("annee") };
  const tz = actor.school.timezone;
  const { items, years } = await asActor(actor, async (db) => ({
    items: await listLibrary(db, actor, filters),
    years: (await loadReferentials(db, actor)).years,
  }));
  const filtered = Object.values(filters).some((v) => v !== "");

  return (
    <>
      <PageHeader
        title="Médiathèque"
        subtitle="Photos et supports des projets. Vous ne voyez que les médias de vos projets et, pour le service communication, ceux dont la diffusion a été autorisée dans une demande. Tout le reste est privé."
      />
      <Card>
        <form action="/mediatheque" className="flex flex-wrap items-end gap-3 text-sm">
          <label>
            <span className="label">Légende, fichier ou projet</span>
            <input name="q" defaultValue={filters.q} className="input w-64" placeholder="musée, affiche…" />
          </label>
          <label>
            <span className="label">Nature</span>
            <select name="nature" defaultValue={filters.kind} className="input">
              <option value="">Toutes</option>
              {MEDIA_KINDS.map((k) => (
                <option key={k} value={k}>
                  {MEDIA_KIND_LABELS[k].split(" (")[0]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Diffusion</span>
            <select name="diffusion" defaultValue={filters.rights} className="input">
              <option value="">Tous</option>
              <option value="prive">Privé</option>
              <option value="autorise">Diffusion autorisée</option>
            </select>
          </label>
          <label>
            <span className="label">Année scolaire</span>
            <select name="annee" defaultValue={filters.yearId} className="input">
              <option value="">Toutes</option>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-secondary">
            Filtrer
          </button>
          {filtered ? (
            <Link href="/mediatheque" className="btn-ghost">
              Tout afficher
            </Link>
          ) : null}
        </form>
        <p className="hint mt-2">La recherche porte sur les légendes saisies, les noms de fichier et les intitulés de projet, pas sur le contenu des images.</p>
      </Card>

      <div className="mt-6">
        {items.length === 0 ? (
          <Empty>{filtered ? "Aucun média ne correspond à ces filtres." : "Aucun média ne vous est accessible pour le moment."}</Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((m) => (
              <MediaCard
                key={m.id}
                timezone={tz}
                media={{
                  id: m.id, filename: m.filename, kind: m.kind, caption: m.caption, isImage: m.isImage, sizeBytes: m.sizeBytes,
                  authorized: m.rights.authorized, channels: m.rights.channels, basis: m.rights.basis, rightsByName: m.rights.byName, rightsAt: m.rights.at,
                }}
              >
                <p className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-600">
                  {m.team ? (
                    <Link href={`/fiches/${m.projectId}/communication#media-${m.id}`} prefetch={false} className="link">
                      {m.projectTitle || "(sans titre)"}
                    </Link>
                  ) : (
                    <span className="font-medium text-slate-800">{m.projectTitle || "(sans titre)"}</span>
                  )}
                  <br />
                  Déposé le {formatInstant(m.uploadedAt, tz)}
                </p>
                {!m.team && m.requests.length > 0 ? (
                  <p className="mt-1 text-xs">
                    <Link href={`/communication/${m.requests[0].id}`} prefetch={false} className="link">
                      Voir la demande
                    </Link>
                  </p>
                ) : null}
              </MediaCard>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
