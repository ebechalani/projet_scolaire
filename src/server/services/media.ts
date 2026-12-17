// Médiathèque privée : photos et supports d'un projet, stockés dans la base de
// l'établissement derrière les politiques d'isolation. Un média n'est vu que
// par l'équipe du projet ; le service communication n'y accède qu'après une
// déclaration explicite des droits de diffusion ET une demande qui le cite.

import { createHash } from "node:crypto";
import { hasRole, type Actor } from "../actor";
import { named, type Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { stripImageMetadata, UnreadableImage } from "../media-clean";
import { safeFilename } from "./attachments";
import { notify } from "./notifications";
import { actorParams, loadVisibleProject, logEvent, SQL_TEAM, type LoadedProject } from "./projects";
import { channelList, normalizeChannels } from "@/domain/communication";
import { foldText } from "@/domain/recherche";
import {
  MEDIA_KINDS,
  RIGHTS_BASES,
  RIGHTS_BASIS_LABELS,
  type Channel,
  type CommStatus,
  type MediaKind,
  type RightsBasis,
} from "@/domain/referentiel";

/** 4 Mo par fichier : compatible avec la limite d'envoi des hébergeurs sans serveur. */
export const MEDIA_MAX_BYTES = 4 * 1024 * 1024;
export const MEDIA_MAX_COUNT = 40;

type FileType = { mime: string; image: "jpeg" | "png" | null; magic: (b: Buffer) => boolean };

const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05);
const JPEG: FileType = { mime: "image/jpeg", image: "jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 };
const PNG: FileType = { mime: "image/png", image: "png", magic: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 };

const TYPES: Record<MediaKind, Record<string, FileType>> = {
  photo: { jpg: JPEG, jpeg: JPEG, png: PNG },
  support: {
    jpg: JPEG,
    jpeg: JPEG,
    png: PNG,
    pdf: { mime: "application/pdf", image: null, magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
    docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", image: null, magic: isZip },
    pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", image: null, magic: isZip },
  },
};

export const MEDIA_EXTENSIONS: Record<MediaKind, string[]> = {
  photo: ["jpg", "png"],
  support: ["jpg", "png", "pdf", "docx", "pptx"],
};

export type MediaRights = {
  authorized: boolean;
  channels: Channel[];
  basis: RightsBasis | null;
  byName: string | null;
  at: Date | null;
};

export type MediaItem = {
  id: string;
  projectId: string;
  projectTitle: string;
  kind: MediaKind;
  filename: string;
  mime: string;
  isImage: boolean;
  sizeBytes: number;
  caption: string;
  rights: MediaRights;
  uploadedByName: string;
  uploadedAt: Date;
  /** Demandes au service communication qui citent ce média. */
  requests: { id: string; title: string; status: CommStatus }[];
  /** Vrai si la personne fait partie de l'équipe du projet. */
  team: boolean;
};

type MediaRow = {
  id: string;
  project_id: string;
  project_title: string;
  kind: MediaKind;
  filename: string;
  mime: string;
  size_bytes: number;
  caption: string | null;
  rights_status: "prive" | "autorise";
  rights_channels: Channel[];
  rights_basis: RightsBasis | null;
  rights_by_name: string | null;
  rights_at: Date | null;
  uploaded_by_name: string;
  uploaded_at: Date;
  requests: { id: string; title: string; status: CommStatus }[];
  team: boolean;
};

const MEDIA_COLUMNS = `
  m.id, m.project_id, p.title as project_title, m.kind, m.filename, m.mime, m.size_bytes, m.caption,
  m.rights_status, m.rights_channels, m.rights_basis, m.rights_by_name, m.rights_at,
  m.uploaded_by_name, m.uploaded_at,
  (select coalesce(json_agg(json_build_object('id', r.id, 'title', r.title, 'status', r.status) order by r.requested_at), '[]')
     from communication_request_media l join communication_requests r on r.id = l.request_id
    where l.media_id = m.id) as requests,
  ${SQL_TEAM} as team`;

/**
 * Qui voit un média : l'équipe du projet, ou le service communication si les
 * droits de diffusion ont été déclarés et qu'une demande cite ce média.
 */
const SQL_MEDIA_ACCESS = `(
  ${SQL_TEAM}
  or (:is_comm and m.rights_status = 'autorise'
      and exists (select 1 from communication_request_media l where l.media_id = m.id))
)`;

function mediaParams(actor: Actor) {
  return { ...actorParams(actor), is_comm: hasRole(actor, "communication") };
}

const mapMedia = (r: MediaRow): MediaItem => ({
  id: r.id,
  projectId: r.project_id,
  projectTitle: r.project_title,
  kind: r.kind,
  filename: r.filename,
  mime: r.mime,
  isImage: r.mime === "image/jpeg" || r.mime === "image/png",
  sizeBytes: r.size_bytes,
  caption: r.caption ?? "",
  rights: {
    authorized: r.rights_status === "autorise",
    channels: r.rights_channels,
    basis: r.rights_basis,
    byName: r.rights_by_name,
    at: r.rights_at,
  },
  uploadedByName: r.uploaded_by_name,
  uploadedAt: r.uploaded_at,
  requests: r.requests,
  team: r.team,
});

/** Les médias sont réservés à l'équipe : pour toute autre personne, la rubrique n'existe pas. */
async function teamProject(db: Db, actor: Actor, projectId: string, lock = false): Promise<LoadedProject> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock });
  if (!access.isTeam) throw introuvable("Dossier introuvable.");
  return project;
}

export async function listProjectMedia(db: Db, actor: Actor, projectId: string): Promise<MediaItem[]> {
  await teamProject(db, actor, projectId);
  const [sql, params] = named(
    `select ${MEDIA_COLUMNS}
       from media m join projects p on p.id = m.project_id
      where m.school_id = :school and m.project_id = :project
      order by m.uploaded_at`,
    { ...mediaParams(actor), project: projectId },
  );
  return (await db.query<MediaRow>(sql, params)).map(mapMedia);
}

export async function addMedia(
  db: Db,
  actor: Actor,
  projectId: string,
  input: { filename: string; data: Buffer; kind: string; caption?: string },
): Promise<string> {
  const project = await teamProject(db, actor, projectId, true);
  if (["refusee", "annulee"].includes(project.core.status)) throw refuse("Ce dossier est clos : aucun média ne peut y être ajouté.");
  if (!(MEDIA_KINDS as readonly string[]).includes(input.kind)) throw invalide("Type de média inconnu.");
  const kind = input.kind as MediaKind;

  const filename = safeFilename(input.filename);
  const extension = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
  const type = TYPES[kind][extension];
  if (!filename || !type) throw invalide(`Format non accepté. Formats possibles : ${MEDIA_EXTENSIONS[kind].join(", ")}.`);
  if (input.data.length === 0) throw invalide("Le fichier est vide.");
  if (input.data.length > MEDIA_MAX_BYTES) throw invalide("Le fichier dépasse 4 Mo.");
  if (!type.magic(input.data)) throw invalide("Le contenu du fichier ne correspond pas à son extension.");

  // Les métadonnées d'une image (lieu, appareil, auteur) ne sont jamais conservées.
  let data = input.data;
  if (type.image) {
    try {
      data = stripImageMetadata(input.data, type.image);
    } catch (error) {
      if (error instanceof UnreadableImage) throw invalide("Cette image est illisible ou abîmée : elle n'a pas été enregistrée.");
      throw error;
    }
  }

  const count = await db.one<{ n: string }>("select count(*) as n from media where project_id = $1", [projectId]);
  if (Number(count.n) >= MEDIA_MAX_COUNT) throw invalide(`Un projet ne peut pas contenir plus de ${MEDIA_MAX_COUNT} médias.`);
  const sha256 = createHash("sha256").update(data).digest("hex");
  const duplicate = await db.maybeOne("select 1 from media where project_id = $1 and sha256 = $2", [projectId, sha256]);
  if (duplicate) throw invalide("Ce fichier est déjà dans la médiathèque du projet.");

  const caption = (input.caption ?? "").trim().slice(0, 300);
  const row = await db.one<{ id: string }>(
    `insert into media (school_id, project_id, kind, filename, mime, size_bytes, sha256, data, caption, uploaded_by, uploaded_by_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, nullif($9, ''), $10, $11) returning id`,
    [actor.schoolId, projectId, kind, filename, type.mime, data.length, sha256, data, caption, actor.memberId, actor.displayName],
  );
  await logEvent(db, actor, projectId, { kind: "media", message: `Média déposé dans la médiathèque du projet (privé) : ${filename}.` });
  return row.id;
}

async function loadTeamMedia(db: Db, actor: Actor, projectId: string, mediaId: string): Promise<{ filename: string; rights_status: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(mediaId)) throw introuvable("Média introuvable.");
  const row = await db.maybeOne<{ filename: string; rights_status: string }>(
    "select filename, rights_status from media where school_id = $1 and project_id = $2 and id = $3 for update",
    [actor.schoolId, projectId, mediaId],
  );
  if (!row) throw introuvable("Média introuvable.");
  return row;
}

async function communicationMembers(db: Db, schoolId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    "select id from memberships where school_id = $1 and status = 'actif' and 'communication' = any(roles)",
    [schoolId],
  );
  return rows.map((r) => r.id);
}

/** Prévient le service communication qu'un média déjà publié n'est plus diffusable. */
async function warnPublished(db: Db, actor: Actor, mediaId: string, filename: string, reason: string): Promise<void> {
  const published = await db.query<{ id: string; title: string }>(
    `select r.id, r.title from communication_request_media l join communication_requests r on r.id = l.request_id
      where l.media_id = $1 and r.status = 'publie'`,
    [mediaId],
  );
  if (published.length === 0) return;
  const recipients = await communicationMembers(db, actor.schoolId);
  for (const request of published) {
    await notify(db, actor.schoolId, recipients, {
      kind: "media_retire",
      projectId: null,
      title: `Support à retirer : ${filename}`,
      body: `${actor.displayName} ${reason} Ce support figure dans la publication « ${request.title} » : retirez-le des canaux concernés.`,
      href: `/communication/${request.id}`,
      dedupeKey: `media_retire:${mediaId}:${request.id}:${Date.now()}`,
    });
  }
}

/**
 * Contrôle explicite des droits de diffusion. Sans canal coché, le média
 * redevient privé. Sinon, la personne indique sur quoi repose l'autorisation et
 * la confirme : son nom et la date sont conservés.
 */
export async function setMediaRights(
  db: Db,
  actor: Actor,
  projectId: string,
  mediaId: string,
  input: { channels: string[]; basis: string; confirmed: boolean },
): Promise<void> {
  await teamProject(db, actor, projectId, true);
  const media = await loadTeamMedia(db, actor, projectId, mediaId);
  const channels = normalizeChannels(input.channels);

  if (channels.length === 0) {
    if (media.rights_status === "prive") return;
    await db.query(
      `update media set rights_status = 'prive', rights_channels = '{}', rights_basis = null,
              rights_by = null, rights_by_name = null, rights_at = null
        where school_id = $1 and id = $2`,
      [actor.schoolId, mediaId],
    );
    await logEvent(db, actor, projectId, { kind: "media", message: `Droits de diffusion retirés : « ${media.filename} » redevient privé.` });
    await warnPublished(db, actor, mediaId, media.filename, "a retiré les droits de diffusion de ce support.");
    return;
  }
  if (!(RIGHTS_BASES as readonly string[]).includes(input.basis)) {
    throw invalide("Indiquez sur quoi repose l'autorisation de diffusion.");
  }
  if (!input.confirmed) throw invalide("Cochez la confirmation : les droits de diffusion se déclarent explicitement.");
  const basis = input.basis as RightsBasis;
  await db.query(
    `update media set rights_status = 'autorise', rights_channels = $3, rights_basis = $4,
            rights_by = $5, rights_by_name = $6, rights_at = now()
      where school_id = $1 and id = $2`,
    [actor.schoolId, mediaId, channels, basis, actor.memberId, actor.displayName],
  );
  await logEvent(db, actor, projectId, {
    kind: "media",
    message: `Droits de diffusion déclarés pour « ${media.filename} » — ${channelList(channels)}. Fondement : ${RIGHTS_BASIS_LABELS[basis].toLowerCase()}.`,
  });
}

export async function setMediaCaption(db: Db, actor: Actor, projectId: string, mediaId: string, caption: string): Promise<void> {
  await teamProject(db, actor, projectId, true);
  await loadTeamMedia(db, actor, projectId, mediaId);
  await db.query("update media set caption = nullif($3, '') where school_id = $1 and id = $2", [
    actor.schoolId,
    mediaId,
    caption.trim().slice(0, 300),
  ]);
}

/** Supprime définitivement un média (et le retire des demandes qui le citaient). */
export async function deleteMedia(db: Db, actor: Actor, projectId: string, mediaId: string): Promise<void> {
  await teamProject(db, actor, projectId, true);
  const media = await loadTeamMedia(db, actor, projectId, mediaId);
  await warnPublished(db, actor, mediaId, media.filename, "a supprimé ce support de la médiathèque.");
  await db.query("delete from media where school_id = $1 and id = $2", [actor.schoolId, mediaId]);
  await logEvent(db, actor, projectId, { kind: "media", message: `Média supprimé de la médiathèque : ${media.filename}.` });
}

/** Contenu d'un média : mêmes règles par lien direct que dans les listes. */
export async function getMediaFile(db: Db, actor: Actor, mediaId: string): Promise<{ filename: string; mime: string; data: Buffer; isImage: boolean }> {
  if (!/^[0-9a-f-]{36}$/i.test(mediaId)) throw introuvable("Média introuvable.");
  const [sql, params] = named(
    `select m.filename, m.mime, m.data
       from media m join projects p on p.id = m.project_id
      where m.school_id = :school and m.id = :id and ${SQL_MEDIA_ACCESS}`,
    { ...mediaParams(actor), id: mediaId },
  );
  const row = await db.maybeOne<{ filename: string; mime: string; data: Buffer }>(sql, params);
  if (!row) throw introuvable("Média introuvable.");
  return { ...row, isImage: row.mime === "image/jpeg" || row.mime === "image/png" };
}

export type LibraryFilters = { q?: string; kind?: string; rights?: string; yearId?: string };

/** Médiathèque de l'établissement, limitée aux médias que la personne a le droit de voir. */
export async function listLibrary(db: Db, actor: Actor, filters: LibraryFilters = {}): Promise<MediaItem[]> {
  const [sql, params] = named(
    `select ${MEDIA_COLUMNS}
       from media m join projects p on p.id = m.project_id
      where m.school_id = :school and ${SQL_MEDIA_ACCESS}
        and (:kind = '' or m.kind = :kind)
        and (:rights = '' or m.rights_status = :rights)
        and (:year = '' or p.school_year_id::text = :year)
        and (:q = '' or app.fold(concat_ws(' ', m.caption, m.filename, p.title)) like '%' || :q || '%')
      order by m.uploaded_at desc
      limit 300`,
    {
      ...mediaParams(actor),
      kind: (MEDIA_KINDS as readonly string[]).includes(filters.kind ?? "") ? filters.kind! : "",
      rights: filters.rights === "prive" || filters.rights === "autorise" ? filters.rights : "",
      year: /^[0-9a-f-]{36}$/i.test(filters.yearId ?? "") ? filters.yearId! : "",
      q: foldText((filters.q ?? "").trim().slice(0, 80)).replace(/[%_\\]/g, " "),
    },
  );
  return (await db.query<MediaRow>(sql, params)).map(mapMedia);
}
