import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { todayIn } from "@/domain/dates";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { loadReferentials } from "@/server/services/referentials";
import { getAnnualReport } from "@/server/services/stats";

export const metadata = { title: "Bilan annuel" };

export default async function AnnualReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const requested = typeof params.annee === "string" ? params.annee : "";
  const { years, view } = await asActor(actor, async (db) => {
    const refs = await loadReferentials(db, actor);
    const yearId = requested || refs.years.find((y) => y.isCurrent)?.id || refs.years[0]?.id || "";
    return { years: refs.years, view: yearId ? { yearId, data: await getAnnualReport(db, actor, yearId, todayIn(actor.school.timezone)) } : null };
  });
  if (!view || !view.data) notFound();
  const { report } = view.data;

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href={`/statistiques?annee=${view.yearId}`} className="link">
          ← Statistiques
        </Link>
      </p>
      <PageHeader
        title={report.title}
        subtitle="Texte rédigé automatiquement à partir des chiffres calculés par l'application, sans IA : chaque phrase reprend un nombre vérifiable dans les statistiques."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/api/statistiques/bilan-annuel?annee=${view.yearId}&format=docx`} className="btn-secondary" download>
              Exporter en Word
            </a>
            <a href={`/api/statistiques/bilan-annuel?annee=${view.yearId}&format=pdf`} className="btn-secondary" download>
              Exporter en PDF
            </a>
          </div>
        }
      />
      <form action="/statistiques/bilan-annuel" className="mb-6 flex flex-wrap items-end gap-2 text-sm">
        <label>
          <span className="label">Année scolaire</span>
          <select name="annee" defaultValue={view.yearId} className="input">
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-secondary">
          Afficher
        </button>
      </form>
      <Card>
        <article className="space-y-5">
          {report.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-base font-semibold text-slate-900">{section.heading}</h2>
              {section.paragraphs.map((p, i) => (
                <p key={i} className="mt-2 text-sm leading-relaxed text-slate-900">
                  {p}
                </p>
              ))}
            </section>
          ))}
          <p className="border-t border-slate-200 pt-3 text-xs text-slate-600">{report.note}</p>
        </article>
      </Card>
      <p className="hint mt-3">Le document exporté est modifiable : relisez-le et complétez-le avant toute diffusion.</p>
    </>
  );
}
