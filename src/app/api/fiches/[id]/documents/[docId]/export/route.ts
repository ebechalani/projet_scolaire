import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { isExportFormat, prepareDocumentExport, renderExport } from "@/server/services/exports";

/** Export Word ou PDF d'un document du dossier, avec l'en-tête de l'établissement. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; docId: string }> }): Promise<Response> {
  const { id, docId } = await params;
  const format = new URL(request.url).searchParams.get("format");
  const actor = (await getSession())?.actor;
  if (!actor || !isExportFormat(format)) return new Response(null, { status: 404 });
  try {
    const prepared = await asActor(actor, (db) => prepareDocumentExport(db, actor, id, docId));
    return downloadResponse(await renderExport(prepared, format));
  } catch (error) {
    return downloadError(error);
  }
}
