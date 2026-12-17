// Réponses de téléchargement : toujours en pièce jointe, jamais mises en cache.

import { AppError } from "./errors";

export function downloadResponse(file: { data: Buffer; fileName: string; mime: string }): Response {
  // Nom ASCII de repli + nom complet encodé (RFC 5987).
  const ascii = file.fileName.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || "fichier";
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(file.data.length),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** Introuvable ou non autorisé : même réponse, sans indice. Le reste est une vraie erreur. */
export function downloadError(error: unknown): Response {
  if (error instanceof AppError) return new Response(null, { status: 404 });
  console.error("[téléchargement]", error instanceof Error ? error.message : "erreur inconnue");
  return new Response(null, { status: 500 });
}
