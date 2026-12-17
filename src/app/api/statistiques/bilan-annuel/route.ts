import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { isExportFormat, prepareAnnualReportExport, renderExport } from "@/server/services/exports";

/** Bilan annuel en Word ou en PDF, sur le périmètre de la personne connectée. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const actor = (await getSession())?.actor;
  if (!actor || !isExportFormat(format)) return new Response(null, { status: 404 });
  try {
    const prepared = await asActor(actor, (db) => prepareAnnualReportExport(db, actor, url.searchParams.get("annee") ?? ""));
    if (!prepared) return new Response(null, { status: 404 });
    return downloadResponse(await renderExport(prepared, format));
  } catch (error) {
    return downloadError(error);
  }
}
