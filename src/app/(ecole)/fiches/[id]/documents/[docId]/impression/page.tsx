import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/document-composer";
import { formatDateLong, todayIn } from "@/domain/dates";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { AppError } from "@/server/errors";
import { getDocument } from "@/server/services/documents";
import { getSchoolSettings } from "@/server/services/referentials";

export default async function PrintPage({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const { actor } = await loadDossier(id);
  const data = await asActor(actor, async (db) => {
    try {
      return { document: await getDocument(db, actor, id, docId), school: await getSchoolSettings(db, actor) };
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  });
  if (!data) notFound();
  const { document, school } = data;
  const draft = document.status !== "finalise" || document.needsReview;

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <Link href={`/fiches/${id}/documents/${docId}`} className="btn-secondary">
          ← Retour au document
        </Link>
        <PrintButton />
        <a href={`/api/fiches/${id}/documents/${docId}/export?format=docx`} className="btn-secondary" download>
          Exporter en Word
        </a>
        <a href={`/api/fiches/${id}/documents/${docId}/export?format=pdf`} className="btn-secondary" download>
          Exporter en PDF
        </a>
      </div>
      <article className="mx-auto max-w-3xl bg-white p-10 text-slate-900 shadow-sm print:max-w-none print:p-0 print:shadow-none">
        <header className="mb-8 flex items-center gap-4 border-b-2 pb-4" style={{ borderColor: school.brandColor }}>
          {school.hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/api/logo" alt="" className="h-16 w-auto max-w-[10rem] object-contain" />
          ) : null}
          <div className="flex-1">
            <p className="text-xl font-bold">{school.name}</p>
            <p className="whitespace-pre-line text-xs text-slate-600">{[school.address, [school.contactPhone, school.contactEmail].filter(Boolean).join(" · ")].filter(Boolean).join("\n")}</p>
          </div>
          {school.hasPartnerLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/api/logo?emplacement=partenaire" alt="" className="h-16 w-auto max-w-[14rem] object-contain" />
          ) : null}
        </header>
        {draft ? (
          <p className="mb-6 border-2 border-dashed border-slate-500 px-3 py-2 text-center text-sm font-bold uppercase tracking-wide">
            Projet — {document.needsReview ? "document à revérifier" : "document non finalisé"}, ne pas diffuser
          </p>
        ) : null}
        <p className="mb-6 text-right text-sm">Le {formatDateLong(todayIn(school.timezone))}</p>
        <h1 className="mb-6 text-lg font-bold">{document.title}</h1>
        <div className="whitespace-pre-line text-[15px] leading-relaxed">{document.content}</div>
      </article>
    </div>
  );
}
