// Demandes adressées au service communication. L'équipe du projet dépose un
// texte et choisit des supports ; le service communication prépare, puis
// indique ce qu'il a publié. L'application ne publie rien elle-même : la
// publication reste un geste humain, sur les canaux habituels de l'école.

import { hasRole, type Actor } from "../actor";
import type { Db } from "../db";
import { conflit, introuvable, invalide, refuse } from "../errors";
import { notify } from "./notifications";
import { loadVisibleProject, logEvent, type LoadedProject } from "./projects";
import { channelList, normalizeChannels, publicationBlockers } from "@/domain/communication";
import { formatDateLong, formatPeriod, isIsoDate, normalizeTime } from "@/domain/dates";
import type { FicheData } from "@/domain/fiche";
import {
  ACTION_TYPE_LABELS,
  COMM_STATUS_LABELS,
  COMM_STATUSES,
  PROJECT_STATUS_LABELS,
  type ActionType,
  type Channel,
  type CommStatus,
  type MediaKind,
  type ProjectStatus,
  type RightsBasis,
} from "@/domain/referentiel";

export function canViewCommunication(actor: Actor): boolean {
  return hasRole(actor, "communication");
}

/** Une demande s'adresse au service communication une fois l'action autorisée. */
const REQUEST_STATUSES: ProjectStatus[] = ["validee", "realisee"];

export type RequestMedia = {
  id: string;
  filename: string;
  kind: MediaKind;
  caption: string;
  isImage: boolean;
  authorized: boolean;
  channels: Channel[];
  basis: RightsBasis | null;
  rightsByName: string | null;
  rightsAt: Date | null;
};

export type CommRequest = {
  id: string;
  projectId: string;
  title: string;
  body: string;
  channels: Channel[];
  dueDate: string | null;
  status: CommStatus;
  late: boolean;
  finalText: string;
  commNote: string;
  handledByName: string | null;
  publishedChannels: Channel[];
  publicationRef: string;
  publishedByName: string | null;
  publishedAt: Date | null;
  requestedByName: string;
  requestedAt: Date;
  media: RequestMedia[];
};

type RequestRow = {
  id: string;
  project_id: string;
  title: string;
  body: string;
  channels: Channel[];
  due_date: string | null;
  status: CommStatus;
  final_text: string | null;
  comm_note: string | null;
  handled_by_name: string | null;
  published_channels: Channel[];
  publication_ref: string | null;
  published_by_name: string | null;
  published_at: Date | null;
  requested_by_name: string;
  requested_at: Date;
  media: {
    id: string;
    filename: string;
    kind: MediaKind;
    caption: string | null;
    mime: string;
    rights_status: string;
    rights_channels: Channel[];
    rights_basis: RightsBasis | null;
    rights_by_name: string | null;
    rights_at: string | null;
  }[];
};

const REQUEST_COLUMNS = `
  r.id, r.project_id, r.title, r.body, r.channels, r.due_date, r.status, r.final_text, r.comm_note,
  r.handled_by_name, r.published_channels, r.publication_ref, r.published_by_name, r.published_at,
  r.requested_by_name, r.requested_at,
  (select coalesce(json_agg(json_build_object(
            'id', m.id, 'filename', m.filename, 'kind', m.kind, 'caption', m.caption, 'mime', m.mime,
            'rights_status', m.rights_status, 'rights_channels', m.rights_channels, 'rights_basis', m.rights_basis,
            'rights_by_name', m.rights_by_name, 'rights_at', m.rights_at) order by m.uploaded_at), '[]')
     from communication_request_media l join media m on m.id = l.media_id
    where l.request_id = r.id) as media`;

function mapRequest(r: RequestRow, today: string): CommRequest {
  return {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    body: r.body,
    channels: r.channels,
    dueDate: r.due_date,
    status: r.status,
    late: r.status !== "publie" && r.due_date !== null && r.due_date < today,
    finalText: r.final_text ?? "",
    commNote: r.comm_note ?? "",
    handledByName: r.handled_by_name,
    publishedChannels: r.published_channels,
    publicationRef: r.publication_ref ?? "",
    publishedByName: r.published_by_name,
    publishedAt: r.published_at,
    requestedByName: r.requested_by_name,
    requestedAt: r.requested_at,
    media: r.media.map((m) => ({
      id: m.id,
      filename: m.filename,
      kind: m.kind,
      caption: m.caption ?? "",
      isImage: m.mime === "image/jpeg" || m.mime === "image/png",
      authorized: m.rights_status === "autorise",
      channels: m.rights_channels,
      basis: m.rights_basis,
      rightsByName: m.rights_by_name,
      rightsAt: m.rights_at ? new Date(m.rights_at) : null,
    })),
  };
}

// ── Côté équipe du projet ────────────────────────────────────────────────────

async function teamProject(db: Db, actor: Actor, projectId: string, lock = false): Promise<LoadedProject> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock });
  if (!access.isTeam) throw introuvable("Dossier introuvable.");
  return project;
}

export type ProjectCommunication = {
  requests: CommRequest[];
  /** Une demande est possible une fois la fiche validée. */
  canRequest: boolean;
  /** Besoins de communication exprimés dans la fiche. */
  need: string;
};

export async function listProjectRequests(db: Db, actor: Actor, projectId: string, today: string): Promise<ProjectCommunication> {
  const project = await teamProject(db, actor, projectId);
  const rows = await db.query<RequestRow>(
    `select ${REQUEST_COLUMNS} from communication_requests r
      where r.school_id = $1 and r.project_id = $2 order by r.requested_at desc`,
    [actor.schoolId, projectId],
  );
  return {
    requests: rows.map((r) => mapRequest(r, today)),
    canRequest: REQUEST_STATUSES.includes(project.core.status) && project.core.archivedAt === null,
    need: project.fiche.communication,
  };
}

export type RequestInput = { title: string; body: string; channels: string[]; dueDate: string | null; mediaIds: string[] };

async function normalizeRequest(db: Db, actor: Actor, projectId: string, input: RequestInput) {
  const title = input.title.trim().slice(0, 200);
  const body = input.body.trim().slice(0, 8000);
  if (title.length < 3) throw invalide("Donnez un titre à la demande.");
  if (body.length < 10) throw invalide("Rédigez le texte que vous proposez au service communication.");
  const channels = normalizeChannels(input.channels);
  if (channels.length === 0) throw invalide("Choisissez au moins un canal de diffusion.");
  const dueDate = input.dueDate && isIsoDate(input.dueDate) ? input.dueDate : null;
  if (input.dueDate && !dueDate) throw invalide("La date souhaitée est invalide.");

  const ids = [...new Set(input.mediaIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const media = await db.query<{ id: string; filename: string; rights_status: string }>(
    "select id, filename, rights_status from media where school_id = $1 and project_id = $2 and id = any($3)",
    [actor.schoolId, projectId, ids],
  );
  if (media.length !== ids.length) throw invalide("Un support choisi n'appartient pas à ce projet.");
  // Un média privé ne se transmet pas : les droits se déclarent d'abord, explicitement.
  const privateOnes = media.filter((m) => m.rights_status !== "autorise");
  if (privateOnes.length > 0) {
    throw invalide(
      `Déclarez d'abord les droits de diffusion de : ${privateOnes.map((m) => `« ${m.filename} »`).join(", ")}. Un média privé ne peut pas être transmis au service communication.`,
    );
  }
  return { title, body, channels, dueDate, mediaIds: ids };
}

async function communicationMembers(db: Db, schoolId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    "select id from memberships where school_id = $1 and status = 'actif' and 'communication' = any(roles)",
    [schoolId],
  );
  return rows.map((r) => r.id);
}

/** Adresse une demande au service communication (état initial : « À préparer »). */
export async function createRequest(db: Db, actor: Actor, projectId: string, input: RequestInput): Promise<string> {
  const project = await teamProject(db, actor, projectId, true);
  if (!REQUEST_STATUSES.includes(project.core.status)) {
    throw refuse("La demande au service communication s'ouvre une fois la fiche validée.");
  }
  const r = await normalizeRequest(db, actor, projectId, input);
  const row = await db.one<{ id: string }>(
    `insert into communication_requests (school_id, project_id, title, body, channels, due_date, requested_by, requested_by_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [actor.schoolId, projectId, r.title, r.body, r.channels, r.dueDate, actor.memberId, actor.displayName],
  );
  for (const mediaId of r.mediaIds) {
    await db.query("insert into communication_request_media (school_id, request_id, media_id) values ($1, $2, $3)", [
      actor.schoolId, row.id, mediaId,
    ]);
  }
  await logEvent(db, actor, projectId, {
    kind: "communication",
    message: `Demande adressée au service communication : « ${r.title} » (${channelList(r.channels)}${r.dueDate ? `, pour le ${formatDateLong(r.dueDate)}` : ""}).`,
  });
  const recipients = await communicationMembers(db, actor.schoolId);
  await notify(db, actor.schoolId, recipients, {
    kind: "communication_demande",
    projectId: null,
    title: `Demande de communication : ${r.title}`,
    body: `${actor.displayName} — « ${project.core.title} »${r.dueDate ? `, publication souhaitée pour le ${formatDateLong(r.dueDate)}` : ""}.`,
    href: `/communication/${row.id}`,
    dedupeKey: `communication:${row.id}:demande`,
  });
  return row.id;
}

async function lockRequest(db: Db, actor: Actor, requestId: string, projectId?: string): Promise<{ id: string; project_id: string; title: string; status: CommStatus; channels: Channel[]; requested_by: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw introuvable("Demande introuvable.");
  const row = await db.maybeOne<{ id: string; project_id: string; title: string; status: CommStatus; channels: Channel[]; requested_by: string }>(
    `select id, project_id, title, status, channels, requested_by from communication_requests
      where school_id = $1 and id = $2 and ($3::uuid is null or project_id = $3) for update`,
    [actor.schoolId, requestId, projectId ?? null],
  );
  if (!row) throw introuvable("Demande introuvable.");
  return row;
}

/** L'équipe modifie sa demande tant que le service communication ne l'a pas déclarée prête. */
export async function updateRequest(db: Db, actor: Actor, projectId: string, requestId: string, input: RequestInput): Promise<void> {
  await teamProject(db, actor, projectId, true);
  const request = await lockRequest(db, actor, requestId, projectId);
  if (request.status !== "a_preparer") {
    throw conflit("Le service communication a déjà traité cette demande : elle n'est plus modifiable. Adressez-lui une nouvelle demande si besoin.");
  }
  const r = await normalizeRequest(db, actor, projectId, input);
  await db.query(
    `update communication_requests set title = $3, body = $4, channels = $5, due_date = $6,
            overdue_notified_for = case when due_date is distinct from $6::date then null else overdue_notified_for end,
            updated_at = now()
      where school_id = $1 and id = $2`,
    [actor.schoolId, requestId, r.title, r.body, r.channels, r.dueDate],
  );
  await db.query("delete from communication_request_media where request_id = $1", [requestId]);
  for (const mediaId of r.mediaIds) {
    await db.query("insert into communication_request_media (school_id, request_id, media_id) values ($1, $2, $3)", [
      actor.schoolId, requestId, mediaId,
    ]);
  }
  await logEvent(db, actor, projectId, { kind: "communication", message: `Demande au service communication modifiée : « ${r.title} ».` });
}

export async function withdrawRequest(db: Db, actor: Actor, projectId: string, requestId: string): Promise<void> {
  await teamProject(db, actor, projectId, true);
  const request = await lockRequest(db, actor, requestId, projectId);
  if (request.status === "publie") throw conflit("Cette demande a été publiée : elle ne peut plus être retirée.");
  await db.query("delete from communication_requests where school_id = $1 and id = $2", [actor.schoolId, requestId]);
  await logEvent(db, actor, projectId, { kind: "communication", message: `Demande au service communication retirée : « ${request.title} ».` });
  const recipients = await communicationMembers(db, actor.schoolId);
  await notify(db, actor.schoolId, recipients, {
    kind: "communication_retrait",
    projectId: null,
    title: `Demande retirée : ${request.title}`,
    body: `${actor.displayName} a retiré sa demande.`,
    href: "/communication",
    dedupeKey: `communication:${requestId}:retrait`,
  });
}

// ── Côté service communication ───────────────────────────────────────────────

/** Ce que le service communication voit d'un projet : l'utile à sa mission, pas le dossier. */
export type ProjectBrief = {
  title: string;
  typeLabel: string;
  period: string;
  startDate: string | null;
  classNames: string[];
  location: string;
  organizerName: string;
  statusLabel: string;
  cancelled: boolean;
};

export type EditorialItem = CommRequest & { project: ProjectBrief; hiddenMedia: number };

type EditorialRow = RequestRow & {
  project_title: string;
  action_type: ActionType | null;
  project_status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  organizer_name: string;
  class_names: string[];
};

const BRIEF_COLUMNS = `
  p.title as project_title, p.action_type, p.status as project_status, p.start_date, p.end_date, p.start_time, p.end_time,
  p.location, o.display_name as organizer_name,
  (select coalesce(array_agg(c.name order by c.sort, c.name), '{}')
     from project_classes pc join classes c on c.id = pc.class_id where pc.project_id = p.id) as class_names`;

function brief(r: EditorialRow): ProjectBrief {
  return {
    title: r.project_title || "(sans titre)",
    typeLabel: r.action_type ? ACTION_TYPE_LABELS[r.action_type] : "",
    period: formatPeriod(r.start_date, r.end_date, normalizeTime(r.start_time), normalizeTime(r.end_time)),
    startDate: r.start_date,
    classNames: r.class_names,
    location: r.location ?? "",
    organizerName: r.organizer_name,
    statusLabel: PROJECT_STATUS_LABELS[r.project_status],
    cancelled: r.project_status === "annulee" || r.project_status === "refusee",
  };
}

/** Le service communication ne voit que les supports autorisés ; les autres sont seulement comptés. */
function forCommunication(r: EditorialRow, today: string): EditorialItem {
  const request = mapRequest(r, today);
  const visible = request.media.filter((m) => m.authorized);
  return { ...request, media: visible, hiddenMedia: request.media.length - visible.length, project: brief(r) };
}

export type CommunicationNeed = { projectId: string; need: string; project: ProjectBrief };

export type Editorial = {
  requests: EditorialItem[];
  /** Fiches validées qui expriment un besoin de communication, sans demande pour l'instant. */
  needs: CommunicationNeed[];
};

/** Calendrier éditorial : toutes les demandes de l'établissement, par échéance. */
export async function listEditorial(db: Db, actor: Actor, today: string): Promise<Editorial> {
  if (!canViewCommunication(actor)) throw refuse("Cette page est réservée au service communication.");
  const rows = await db.query<EditorialRow>(
    `select ${REQUEST_COLUMNS}, ${BRIEF_COLUMNS}
       from communication_requests r
       join projects p on p.id = r.project_id
       join memberships o on o.id = p.organizer_id
      where r.school_id = $1
      order by r.due_date nulls last, r.requested_at`,
    [actor.schoolId],
  );
  const needRows = await db.query<EditorialRow & { details: Partial<FicheData> }>(
    `select p.id, p.details, ${BRIEF_COLUMNS}
       from projects p join memberships o on o.id = p.organizer_id
      where p.school_id = $1 and p.status = 'validee' and p.archived_at is null
        and coalesce(p.end_date, p.start_date) >= $2::date - 30
        and btrim(coalesce(p.details->>'communication', '')) <> ''
        and not exists (select 1 from communication_requests r where r.project_id = p.id)
      order by p.start_date`,
    [actor.schoolId, today],
  );
  return {
    requests: rows.map((r) => forCommunication(r, today)),
    needs: needRows.map((r) => ({ projectId: r.id, need: (r.details.communication ?? "").trim(), project: brief(r) })),
  };
}

export async function getEditorialRequest(db: Db, actor: Actor, requestId: string, today: string): Promise<EditorialItem> {
  if (!canViewCommunication(actor)) throw introuvable("Demande introuvable.");
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw introuvable("Demande introuvable.");
  const row = await db.maybeOne<EditorialRow>(
    `select ${REQUEST_COLUMNS}, ${BRIEF_COLUMNS}
       from communication_requests r
       join projects p on p.id = r.project_id
       join memberships o on o.id = p.organizer_id
      where r.school_id = $1 and r.id = $2`,
    [actor.schoolId, requestId],
  );
  if (!row) throw introuvable("Demande introuvable.");
  return forCommunication(row, today);
}

export async function countPendingRequests(db: Db, actor: Actor): Promise<number> {
  if (!canViewCommunication(actor)) return 0;
  const row = await db.one<{ n: string }>(
    "select count(*) as n from communication_requests where school_id = $1 and status = 'a_preparer'",
    [actor.schoolId],
  );
  return Number(row.n);
}

export type HandlingInput = {
  status: string;
  finalText: string;
  commNote: string;
  publishedChannels: string[];
  publicationRef: string;
  /** Case cochée par le service communication au moment d'indiquer la publication. */
  rightsChecked: boolean;
};

/**
 * Le service communication fait avancer la demande. Indiquer « Publié » exige
 * un contrôle explicite : la case est cochée ET le serveur vérifie que chaque
 * support est autorisé pour chacun des canaux de publication.
 */
export async function handleRequest(db: Db, actor: Actor, requestId: string, input: HandlingInput): Promise<void> {
  if (!canViewCommunication(actor)) throw refuse("Seul le service communication peut traiter cette demande.");
  if (!(COMM_STATUSES as readonly string[]).includes(input.status)) throw invalide("État inconnu.");
  const status = input.status as CommStatus;
  const request = await lockRequest(db, actor, requestId);
  const project = await db.one<{ title: string; status: ProjectStatus; organizer_id: string; archived_at: Date | null }>(
    "select title, status, organizer_id, archived_at from projects where school_id = $1 and id = $2",
    [actor.schoolId, request.project_id],
  );
  const finalText = input.finalText.trim().slice(0, 8000);
  const commNote = input.commNote.trim().slice(0, 2000);
  const publicationRef = input.publicationRef.trim().slice(0, 500);

  let publishedChannels: Channel[] = [];
  if (status === "publie") {
    if (project.status === "annulee" || project.status === "refusee") {
      throw conflit("L'action a été annulée ou refusée : cette demande ne peut pas être publiée.");
    }
    publishedChannels = normalizeChannels(input.publishedChannels);
    if (publishedChannels.length === 0) throw invalide("Indiquez sur quels canaux la publication a eu lieu.");
    const outside = publishedChannels.filter((c) => !request.channels.includes(c));
    if (outside.length > 0) throw invalide(`L'équipe n'a pas demandé de diffusion sur : ${channelList(outside)}.`);
    if (!input.rightsChecked) throw invalide("Cochez le contrôle des droits de diffusion avant d'indiquer la publication.");
    const media = await db.query<{ filename: string; rights_status: string; rights_channels: Channel[] }>(
      `select m.filename, m.rights_status, m.rights_channels
         from communication_request_media l join media m on m.id = l.media_id
        where l.request_id = $1 order by m.uploaded_at`,
      [requestId],
    );
    const blockers = publicationBlockers(
      publishedChannels,
      media.map((m) => ({ filename: m.filename, authorized: m.rights_status === "autorise", channels: m.rights_channels })),
    );
    if (blockers.length > 0) {
      throw conflit(`Publication impossible en l'état. ${blockers.join(" ")} Demandez à l'équipe de déclarer les droits, ou retirez ce canal.`);
    }
  }
  if (status === "a_preparer" && request.status !== "a_preparer" && commNote.length < 5) {
    throw invalide("Indiquez à l'équipe ce qui manque avant de remettre la demande « À préparer ».");
  }

  const published = status === "publie";
  await db.query(
    `update communication_requests
        set status = $3, final_text = nullif($4, ''), comm_note = nullif($5, ''),
            handled_by = $6, handled_by_name = $7, handled_at = now(),
            published_channels = $8::text[], publication_ref = nullif($9, ''),
            published_by = $10, published_by_name = $11,
            published_at = case when $12::boolean then now() else null end,
            updated_at = now()
      where school_id = $1 and id = $2`,
    [
      actor.schoolId, requestId, status, finalText, commNote, actor.memberId, actor.displayName, publishedChannels,
      published ? publicationRef : "", published ? actor.memberId : null, published ? actor.displayName : null, published,
    ],
  );

  if (status === request.status) return;
  const message =
    status === "publie"
      ? `Publication indiquée par le service communication : « ${request.title} » (${channelList(publishedChannels)}). Droits de diffusion contrôlés par ${actor.displayName}.`
      : `Demande au service communication « ${request.title} » : ${COMM_STATUS_LABELS[status].toLowerCase()}.${commNote ? ` Message : ${commNote}` : ""}`;
  await logEvent(db, actor, request.project_id, { kind: "communication", role: "communication", message });
  const coorganizers = await db.query<{ member_id: string }>(
    "select member_id from project_people where project_id = $1 and kind = 'coorganisateur'",
    [request.project_id],
  );
  await notify(db, actor.schoolId, [request.requested_by, project.organizer_id, ...coorganizers.map((c) => c.member_id)], {
    kind: "communication_etat",
    projectId: request.project_id,
    title: `Communication — ${COMM_STATUS_LABELS[status].toLowerCase()} : ${request.title}`,
    body: `${actor.displayName} (service communication)${commNote ? ` : ${commNote}` : "."}`,
    href: `/fiches/${request.project_id}/communication`,
    dedupeKey: `communication:${requestId}:${status}:${Date.now()}`,
  });
}

/** Contrôle quotidien : signale une fois chaque demande dont l'échéance est dépassée. */
export async function notifyOverdueRequests(db: Db, schoolId: string, today: string): Promise<number> {
  const rows = await db.query<{ id: string; title: string; due_date: string; requested_by: string; project_id: string }>(
    `select id, title, due_date, requested_by, project_id from communication_requests
      where school_id = $1 and status <> 'publie' and due_date < $2::date
        and (overdue_notified_for is null or overdue_notified_for <> due_date)
      for update`,
    [schoolId, today],
  );
  if (rows.length === 0) return 0;
  const recipients = await communicationMembers(db, schoolId);
  for (const request of rows) {
    const payload = {
      kind: "communication_retard",
      projectId: null,
      title: `Communication en retard : ${request.title}`,
      body: `La publication était souhaitée pour le ${formatDateLong(request.due_date)}.`,
      dedupeKey: `communication:${request.id}:retard:${request.due_date}`,
    };
    await notify(db, schoolId, recipients, { ...payload, href: `/communication/${request.id}` });
    await notify(db, schoolId, [request.requested_by], { ...payload, href: `/fiches/${request.project_id}/communication` });
    await db.query("update communication_requests set overdue_notified_for = due_date where school_id = $1 and id = $2", [schoolId, request.id]);
  }
  return rows.length;
}
