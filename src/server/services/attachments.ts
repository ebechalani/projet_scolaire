// Pièces jointes d'un dossier : stockage privé dans la base de l'établissement,
// derrière les mêmes politiques d'isolation que le reste des données.

import { createHash } from "node:crypto";
import type { Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { EDITABLE_STATUSES, loadVisibleProject, logEvent } from "./projects";
import { ATTACHMENT_CATEGORIES, type AttachmentCategory } from "@/domain/referentiel";

/** 4 Mo par fichier : compatible avec la limite d'envoi des hébergeurs sans serveur. */
export const ATTACHMENT_MAX_BYTES = 4 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 25;

/** Formats acceptés, avec le début de fichier attendu (un fichier renommé est refusé). */
const TYPES: Record<string, { mime: string; magic: (b: Buffer) => boolean }> = {
  pdf: { mime: "application/pdf", magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: isZip },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: isZip },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: isZip },
  odt: { mime: "application/vnd.oasis.opendocument.text", magic: isZip },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", magic: isZip },
  png: { mime: "image/png", magic: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  jpg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  jpeg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  txt: { mime: "text/plain; charset=utf-8", magic: isText },
  csv: { mime: "text/csv; charset=utf-8", magic: isText },
};

function isZip(b: Buffer): boolean {
  return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05);
}

function isText(b: Buffer): boolean {
  return !b.subarray(0, 4096).includes(0);
}

export const ATTACHMENT_EXTENSIONS = Object.keys(TYPES).filter((e) => e !== "jpeg");

export type AttachmentItem = {
  id: string;
  label: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  category: AttachmentCategory;
  uploadedByName: string;
  uploadedAt: Date;
};

/** Nom de fichier sûr : jamais de chemin, jamais de caractère de contrôle. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(-120);
}

export async function listAttachments(db: Db, actor: Actor, projectId: string): Promise<AttachmentItem[]> {
  await loadVisibleProject(db, actor, projectId);
  const rows = await db.query<{
    id: string;
    label: string | null;
    filename: string;
    mime: string;
    size_bytes: number;
    sha256: string;
    category: AttachmentCategory;
    uploaded_by_name: string;
    uploaded_at: Date;
  }>(
    `select id, label, filename, mime, size_bytes, sha256, category, uploaded_by_name, uploaded_at
       from attachments where school_id = $1 and project_id = $2 order by uploaded_at`,
    [actor.schoolId, projectId],
  );
  return rows.map((r) => ({
    id: r.id,
    label: r.label ?? "",
    filename: r.filename,
    mime: r.mime,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
    category: r.category,
    uploadedByName: r.uploaded_by_name,
    uploadedAt: r.uploaded_at,
  }));
}

export async function addAttachment(
  db: Db,
  actor: Actor,
  projectId: string,
  input: { filename: string; data: Buffer; label?: string; category?: string },
): Promise<string> {
  const category = (ATTACHMENT_CATEGORIES as readonly string[]).includes(input.category ?? "piece")
    ? ((input.category ?? "piece") as AttachmentCategory)
    : "piece";
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut joindre une pièce au dossier.");
  if (["refusee", "annulee"].includes(project.core.status)) throw refuse("Ce dossier est clos : aucune pièce ne peut y être ajoutée.");

  const filename = safeFilename(input.filename);
  const extension = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
  const type = TYPES[extension];
  if (!filename || !type) {
    throw invalide(`Format non accepté. Formats possibles : ${ATTACHMENT_EXTENSIONS.join(", ")}.`);
  }
  if (input.data.length === 0) throw invalide("Le fichier est vide.");
  if (input.data.length > ATTACHMENT_MAX_BYTES) throw invalide("Le fichier dépasse 4 Mo.");
  if (!type.magic(input.data)) throw invalide("Le contenu du fichier ne correspond pas à son extension.");

  const count = await db.one<{ n: string }>("select count(*) as n from attachments where project_id = $1", [projectId]);
  if (Number(count.n) >= ATTACHMENT_MAX_COUNT) throw invalide(`Un dossier ne peut pas contenir plus de ${ATTACHMENT_MAX_COUNT} pièces.`);

  const sha256 = createHash("sha256").update(input.data).digest("hex");
  const duplicate = await db.maybeOne("select 1 from attachments where project_id = $1 and sha256 = $2", [projectId, sha256]);
  if (duplicate) throw invalide("Ce fichier est déjà joint au dossier.");

  const label = (input.label ?? "").trim().slice(0, 200);
  const row = await db.one<{ id: string }>(
    `insert into attachments (school_id, project_id, label, filename, mime, size_bytes, sha256, data, uploaded_by, uploaded_by_name, category)
     values ($1, $2, nullif($3, ''), $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [actor.schoolId, projectId, label, filename, type.mime, input.data.length, sha256, input.data, actor.memberId, actor.displayName, category],
  );
  await logEvent(db, actor, projectId, {
    kind: "piece",
    message: category === "compte_rendu_formation" ? `Compte rendu de formation joint au bilan : ${label || filename}.` : `Pièce jointe au dossier : ${label || filename}.`,
  });
  return row.id;
}

/** Contenu d'une pièce : même contrôle d'accès que le dossier, y compris par lien direct. */
export async function getAttachment(
  db: Db,
  actor: Actor,
  projectId: string,
  attachmentId: string,
): Promise<{ filename: string; mime: string; data: Buffer }> {
  await loadVisibleProject(db, actor, projectId);
  if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) throw introuvable("Pièce introuvable.");
  const row = await db.maybeOne<{ filename: string; mime: string; data: Buffer }>(
    "select filename, mime, data from attachments where school_id = $1 and project_id = $2 and id = $3",
    [actor.schoolId, projectId, attachmentId],
  );
  if (!row) throw introuvable("Pièce introuvable.");
  return row;
}

/**
 * Retire une pièce. Une fois la fiche déposée, les pièces font partie du
 * dossier examiné : elles ne se retirent que lorsque la fiche est modifiable.
 */
export async function deleteAttachment(db: Db, actor: Actor, projectId: string, attachmentId: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut retirer une pièce.");
  if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) throw introuvable("Pièce introuvable.");
  // Un compte rendu de formation relève du bilan : il n'est pas examiné par le circuit.
  const target = await db.maybeOne<{ category: AttachmentCategory }>(
    "select category from attachments where school_id = $1 and project_id = $2 and id = $3",
    [actor.schoolId, projectId, attachmentId],
  );
  if (!target) throw introuvable("Pièce introuvable.");
  if (target.category === "piece" && !EDITABLE_STATUSES.includes(project.core.status)) {
    throw refuse("La fiche est déposée : ses pièces font partie du dossier examiné et ne peuvent plus être retirées.");
  }
  const rows = await db.query<{ filename: string; label: string | null }>(
    "delete from attachments where school_id = $1 and project_id = $2 and id = $3 returning filename, label",
    [actor.schoolId, projectId, attachmentId],
  );
  if (rows.length === 0) throw introuvable("Pièce introuvable.");
  await logEvent(db, actor, projectId, { kind: "piece", message: `Pièce retirée du dossier : ${rows[0].label || rows[0].filename}.` });
}
