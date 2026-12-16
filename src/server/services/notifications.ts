// Notifications internes : uniquement les personnes concernées, sans doublon.

import type { Actor } from "../actor";
import type { Db } from "../db";

export type NotificationInput = {
  kind: string;
  projectId: string | null;
  title: string;
  body?: string | null;
  href: string;
  /** Identifie l'événement : un même destinataire ne le reçoit qu'une fois. */
  dedupeKey: string;
};

export async function notify(
  db: Db,
  schoolId: string,
  recipientIds: string[],
  input: NotificationInput,
): Promise<number> {
  const unique = [...new Set(recipientIds)];
  if (unique.length === 0) return 0;
  const rows = await db.query(
    `insert into notifications (school_id, recipient_id, project_id, kind, title, body, href, dedupe_key, email_status)
     select $1, m.id, $3, $4, $5, $6, $7, $8,
            -- L'e-mail part seulement si l'établissement l'a activé et que la personne le souhaite.
            case when s.email_enabled and m.email_notifications then 'en_attente' else 'non_envoye' end
       from memberships m join schools s on s.id = m.school_id
      where m.school_id = $1 and m.id = any($2) and m.status <> 'desactive'
     on conflict (recipient_id, dedupe_key) do nothing
     returning id`,
    [schoolId, unique, input.projectId, input.kind, input.title, input.body ?? null, input.href, input.dedupeKey],
  );
  return rows.length;
}

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string;
  readAt: Date | null;
  createdAt: Date;
};

export async function listNotifications(db: Db, actor: Actor, limit = 50): Promise<NotificationItem[]> {
  const rows = await db.query<{
    id: string;
    kind: string;
    title: string;
    body: string | null;
    href: string;
    read_at: Date | null;
    created_at: Date;
  }>(
    `select id, kind, title, body, href, read_at, created_at
       from notifications
      where school_id = $1 and recipient_id = $2
      order by created_at desc
      limit $3`,
    [actor.schoolId, actor.memberId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    href: r.href,
    readAt: r.read_at,
    createdAt: r.created_at,
  }));
}

export async function countUnread(db: Db, actor: Actor): Promise<number> {
  const row = await db.one<{ n: string }>(
    "select count(*) as n from notifications where school_id = $1 and recipient_id = $2 and read_at is null",
    [actor.schoolId, actor.memberId],
  );
  return Number(row.n);
}

export async function markRead(db: Db, actor: Actor, notificationId: string | "toutes"): Promise<void> {
  if (notificationId === "toutes") {
    await db.query(
      "update notifications set read_at = now() where school_id = $1 and recipient_id = $2 and read_at is null",
      [actor.schoolId, actor.memberId],
    );
  } else {
    await db.query(
      "update notifications set read_at = now() where school_id = $1 and recipient_id = $2 and id = $3 and read_at is null",
      [actor.schoolId, actor.memberId, notificationId],
    );
  }
}
