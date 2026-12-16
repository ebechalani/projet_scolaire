import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { isExportFormat, prepareFicheExport, renderExport } from "@/server/services/exports";

/** Export Word ou PDF de la fiche action : réservé aux personnes autorisées à ouvrir le dossier. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const format = new URL(request.url).searchParams.get("format");
  const actor = (await getSession())?.actor;
  if (!actor || !isExportFormat(format)) return new Response(null, { status: 404 });
  try {
    const prepared = await asActor(actor, (db) => prepareFicheExport(db, actor, id));
    return downloadResponse(await renderExport(prepared, format));
  } catch (error) {
    return downloadError(error);
  }
}
