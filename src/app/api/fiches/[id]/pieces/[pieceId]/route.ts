import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { getAttachment } from "@/server/services/attachments";

/** Pièce jointe : jamais servie sans session ni droit sur le dossier, toujours en téléchargement. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; pieceId: string }> }): Promise<Response> {
  const { id, pieceId } = await params;
  const actor = (await getSession())?.actor;
  if (!actor) return new Response(null, { status: 404 });
  try {
    const piece = await asActor(actor, (db) => getAttachment(db, actor, id, pieceId));
    return downloadResponse({ data: piece.data, fileName: piece.filename, mime: piece.mime });
  } catch (error) {
    return downloadError(error);
  }
}
