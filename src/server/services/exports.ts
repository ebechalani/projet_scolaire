// Exports Word et PDF d'une fiche ou d'un document, avec l'en-tête et le logo
// de l'établissement. Mêmes contrôles d'accès que l'affichage à l'écran.

import type { Actor } from "../actor";
import type { Db } from "../db";
import { renderDocx } from "../export/docx";
import { prepareLogo, type ExportLogo } from "../export/image";
import { renderPdf } from "../export/pdf";
import { loadFicheContext } from "../fiche-labels";
import { listAttachments } from "./attachments";
import { getDocument } from "./documents";
import { displayStatus } from "./projects";
import { getLogo, getSchoolSettings } from "./referentials";
import { getAnnualReport } from "./stats";
import { getDossier, seesFinanceNotes } from "./workflow";
import { formatInstant, todayIn } from "@/domain/dates";
import { buildDocumentExport, buildFicheExport, buildReportExport, type ExportDocument, type ExportSchool } from "@/domain/export";

export const EXPORT_FORMATS = ["docx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(value: string | null): value is ExportFormat {
  return value !== null && (EXPORT_FORMATS as readonly string[]).includes(value);
}

export type PreparedExport = { doc: ExportDocument; logo: ExportLogo | null; partnerLogo: ExportLogo | null; thirdLogo: ExportLogo | null };

async function header(db: Db, actor: Actor): Promise<{ school: ExportSchool; logo: ExportLogo | null; partnerLogo: ExportLogo | null; thirdLogo: ExportLogo | null }> {
  const settings = await getSchoolSettings(db, actor);
  const contact = [settings.contactPhone, settings.contactEmail].filter(Boolean).join(" · ");
  return {
    school: { name: settings.name, address: settings.address || null, contact: contact || null, brandColor: settings.brandColor },
    logo: prepareLogo(await getLogo(db, actor)),
    partnerLogo: prepareLogo(await getLogo(db, actor, "partenaire")),
    thirdLogo: prepareLogo(await getLogo(db, actor, "troisieme")),
  };
}

/** Document rédigé : le texte tel qu'il est enregistré, avec la mention « projet » s'il n'est pas finalisé. */
export async function prepareDocumentExport(db: Db, actor: Actor, projectId: string, documentId: string): Promise<PreparedExport> {
  const document = await getDocument(db, actor, projectId, documentId);
  const { school, logo, partnerLogo, thirdLogo } = await header(db, actor);
  return {
    doc: buildDocumentExport({
      school,
      title: document.title,
      content: document.content,
      finalized: document.status === "finalise",
      needsReview: document.needsReview,
      today: todayIn(actor.school.timezone),
    }),
    logo,
    partnerLogo,
    thirdLogo,
  };
}

/** Fiche action : document interne, réservé aux personnes autorisées à ouvrir le dossier. */
export async function prepareFicheExport(db: Db, actor: Actor, projectId: string): Promise<PreparedExport> {
  const dossier = await getDossier(db, actor, projectId);
  const { core, fiche, budget } = dossier.project;
  const { names } = await loadFicheContext(db, actor);
  const { school, logo, partnerLogo, thirdLogo } = await header(db, actor);
  const pieces = await listAttachments(db, actor, projectId);
  const visas = dossier.steps
    .filter((s) => s.versionNo === core.currentVersion)
    .map((s) => ({
      label: s.label,
      status: s.status,
      decidedByName: s.decidedByName,
      decidedOn: s.decidedAt ? formatInstant(s.decidedAt, actor.school.timezone) : null,
      comment: s.comment,
    }));
  const validated = core.status === "validee" || core.status === "realisee";
  return {
    doc: buildFicheExport({
      school,
      fiche,
      budget,
      labels: { names, organizerName: core.organizerName },
      statusLabel: displayStatus(core.status, dossier.current?.step ?? null),
      draft: !validated,
      versionLabel: core.currentVersion > 0 ? `Version ${core.currentVersion}` : "Brouillon jamais déposé",
      today: todayIn(actor.school.timezone),
      internalNotes: true,
      finance: {
        lines: dossier.finance.lines,
        totals: dossier.finance.totals,
        notes: seesFinanceNotes(actor, dossier.access) ? dossier.finance.notes : null,
      },
      visas,
      pieces: pieces.map((p) => (p.label ? `${p.label} (${p.filename})` : p.filename)),
    }),
    logo,
    partnerLogo,
    thirdLogo,
  };
}

/** Bilan annuel rédigé à partir des statistiques de la personne (même périmètre qu'à l'écran). */
export async function prepareAnnualReportExport(db: Db, actor: Actor, yearId: string): Promise<PreparedExport | null> {
  const today = todayIn(actor.school.timezone);
  const view = await getAnnualReport(db, actor, yearId, today);
  if (!view) return null;
  const { school, logo, partnerLogo, thirdLogo } = await header(db, actor);
  return {
    doc: buildReportExport({ school, title: view.report.title, sections: view.report.sections, note: view.report.note, today }),
    logo,
    partnerLogo,
    thirdLogo,
  };
}

const MIMES: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

export async function renderExport(prepared: PreparedExport, format: ExportFormat): Promise<{ data: Buffer; fileName: string; mime: string }> {
  const data =
    format === "docx"
      ? await renderDocx(prepared.doc, prepared.logo, prepared.partnerLogo, prepared.thirdLogo)
      : await renderPdf(prepared.doc, prepared.logo, prepared.partnerLogo, prepared.thirdLogo);
  return { data, fileName: `${prepared.doc.fileName}.${format}`, mime: MIMES[format] };
}
