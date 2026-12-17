import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { getMediaFile } from "@/server/services/media";

/**
 * Média de la médiathèque : jamais servi sans session ni droit sur ce média.
 * `?apercu=1` affiche une image dans la page ; tout le reste se télécharge.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const actor = (await getSession())?.actor;
  if (!actor) return new Response(null, { status: 404 });
  try {
    const media = await asActor(actor, (db) => getMediaFile(db, actor, id));
    if (media.isImage && new URL(request.url).searchParams.get("apercu") === "1") {
      // Type vérifié à l'envoi (JPEG ou PNG uniquement) : affichage sans exécution possible.
      return new Response(new Uint8Array(media.data), {
        headers: {
          "Content-Type": media.mime,
          "Content-Length": String(media.data.length),
          "Content-Disposition": "inline",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        },
      });
    }
    return downloadResponse({ data: media.data, fileName: media.filename, mime: media.mime });
  } catch (error) {
    return downloadError(error);
  }
}
