// Envoi des notifications par e-mail. La table des notifications sert de file
// d'attente : une notification = au plus un e-mail, donc aucun doublon.

import nodemailer from "nodemailer";
import { hasRole, requireRole, type Actor } from "../actor";
import { withDb, type Db } from "../db";
import { appUrl, emailConfig } from "../env";
import { notifyOverdueTasks } from "./tasks";
import { notifyOverdueRequests } from "./communication";
import { purgeExpiredImports } from "./member-imports";
import { todayIn } from "@/domain/dates";

export type EmailMessage = { to: string; subject: string; text: string; html: string };

export interface EmailTransport {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

let cached: { key: string; transport: EmailTransport | null } | null = null;

/** Transport configuré sur le serveur, ou null si l'envoi n'est pas configuré. */
export function configuredTransport(): EmailTransport | null {
  const config = emailConfig();
  const key = JSON.stringify({ ...config, password: undefined });
  if (cached?.key === key) return cached.transport;
  let transport: EmailTransport | null = null;
  if (config.provider === "console") {
    transport = {
      name: "journal (simulation locale)",
      async send(message) {
        console.log(`[e-mail simulé — non envoyé] à ${message.to} — ${message.subject}\n${message.text}\n`);
      },
    };
  } else if (config.provider === "smtp") {
    const smtp = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: config.password ?? "" } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });
    transport = {
      name: `SMTP (${config.host})`,
      async send(message) {
        await smtp.sendMail({ from: config.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
      },
    };
  }
  cached = { key, transport };
  return transport;
}

export function emailTransportStatus(): { configured: boolean; name: string | null; simulated: boolean } {
  const config = emailConfig();
  const transport = configuredTransport();
  return { configured: transport !== null, name: transport?.name ?? null, simulated: config.provider === "console" };
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Courriel sobre : l'essentiel, puis un lien vers le dossier sécurisé (connexion requise). */
export function buildEmail(input: { to: string; recipientName: string; schoolName: string; title: string; body: string | null; href: string }): EmailMessage {
  const link = `${appUrl()}${input.href.startsWith("/") ? input.href : "/"}`;
  const lines = [
    `Bonjour ${input.recipientName},`,
    "",
    input.title,
    ...(input.body ? [input.body] : []),
    "",
    `Ouvrir dans l'application (connexion Microsoft 365 requise) : ${link}`,
    "",
    `— ${input.schoolName}, gestion des projets scolaires`,
    "Vous recevez ce message parce qu'une action vous concerne. Les préférences d'envoi se règlent dans l'application, rubrique Notifications.",
  ];
  const html = `<p>Bonjour ${escapeHtml(input.recipientName)},</p>
<p><strong>${escapeHtml(input.title)}</strong>${input.body ? `<br>${escapeHtml(input.body)}` : ""}</p>
<p><a href="${escapeHtml(link)}">Ouvrir dans l'application</a> (connexion Microsoft 365 requise)</p>
<p style="color:#475569;font-size:12px">— ${escapeHtml(input.schoolName)}, gestion des projets scolaires<br>Vous recevez ce message parce qu'une action vous concerne. Les préférences d'envoi se règlent dans l'application, rubrique Notifications.</p>`;
  return { to: input.to, subject: `[${input.schoolName}] ${input.title}`.slice(0, 200), text: lines.join("\n"), html };
}

const MAX_ATTEMPTS = 3;

/**
 * Envoie les e-mails en attente d'un établissement. Chaque message est traité
 * dans sa propre transaction et verrouillé : deux exécutions simultanées
 * n'envoient jamais deux fois le même.
 */
export async function sendPendingEmails(
  schoolId: string,
  transport: EmailTransport | null = configuredTransport(),
  limit = 25,
): Promise<{ sent: number; failed: number }> {
  if (!transport) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < limit; i++) {
    const outcome = await withDb({ schoolId }, async (db) => {
      const row = await db.maybeOne<{
        id: string;
        title: string;
        body: string | null;
        href: string;
        email: string;
        display_name: string;
        member_status: string;
        wants_email: boolean;
        school_name: string;
        school_enabled: boolean;
      }>(
        `select n.id, n.title, n.body, n.href, m.email, m.display_name, m.status as member_status,
                m.email_notifications as wants_email, s.name as school_name, s.email_enabled as school_enabled
           from notifications n
           join memberships m on m.id = n.recipient_id
           join schools s on s.id = n.school_id
          where n.school_id = $1 and n.email_status = 'en_attente'
          order by n.created_at
          limit 1
          for update of n skip locked`,
        [schoolId],
      );
      if (!row) return "vide" as const;
      // Réglage changé entre-temps, ou personne désactivée : on n'envoie pas.
      if (!row.school_enabled || !row.wants_email || row.member_status === "desactive") {
        await db.query("update notifications set email_status = 'non_envoye' where id = $1", [row.id]);
        return "ignore" as const;
      }
      try {
        await transport.send(
          buildEmail({ to: row.email, recipientName: row.display_name, schoolName: row.school_name, title: row.title, body: row.body, href: row.href }),
        );
        await db.query(
          "update notifications set email_status = 'envoye', email_sent_at = now(), email_error = null, email_attempts = email_attempts + 1 where id = $1",
          [row.id],
        );
        return "envoye" as const;
      } catch (error) {
        // Le message d'erreur du serveur de messagerie est conservé, tronqué, sans secret.
        const message = (error instanceof Error ? error.message : "erreur inconnue").slice(0, 300);
        await db.query(
          `update notifications
              set email_attempts = email_attempts + 1, email_error = $2,
                  email_status = case when email_attempts + 1 >= $3 then 'echec' else 'en_attente' end
            where id = $1`,
          [row.id, message, MAX_ATTEMPTS],
        );
        return "echec" as const;
      }
    });
    if (outcome === "vide") break;
    if (outcome === "envoye") sent++;
    if (outcome === "echec") {
      failed++;
      // Serveur de messagerie en difficulté : inutile d'insister dans cette passe.
      break;
    }
  }
  return { sent, failed };
}

// ── Contrôle quotidien et travail d'arrière-plan ─────────────────────────────

const dailyDone = new Map<string, string>();

/** Une fois par jour et par établissement : tâches et demandes de communication en retard. */
export async function runDailyJobs(schoolId: string, timezone: string): Promise<boolean> {
  const today = todayIn(timezone);
  if (dailyDone.get(schoolId) === today) return false;
  const ran = await withDb({ schoolId }, async (db) => {
    const claimed = await db.query(
      "update schools set daily_run_on = $2::date where id = $1 and (daily_run_on is null or daily_run_on < $2::date) returning id",
      [schoolId, today],
    );
    if (claimed.length === 0) return false;
    await notifyOverdueTasks(db, schoolId, today);
    await notifyOverdueRequests(db, schoolId, today);
    // Propositions d'import de membres expirées : supprimées, jamais conservées.
    await purgeExpiredImports(db, schoolId);
    return true;
  });
  dailyDone.set(schoolId, today);
  return ran;
}

/** Travail déclenché après une requête : contrôle quotidien puis envois en attente. */
export async function flushSchoolWork(schoolId: string, timezone: string): Promise<void> {
  try {
    await runDailyJobs(schoolId, timezone);
    await sendPendingEmails(schoolId);
  } catch (error) {
    console.error("[arrière-plan]", error instanceof Error ? error.message : "erreur inconnue");
  }
}

/** Tâche planifiée : tous les établissements actifs. */
export async function runScheduledWork(): Promise<{ schools: number; sent: number; failed: number }> {
  const schools = await withDb({ system: true }, (db) =>
    db.query<{ id: string; timezone: string }>("select id, timezone from schools where status = 'active'"),
  );
  let sent = 0;
  let failed = 0;
  for (const school of schools) {
    await runDailyJobs(school.id, school.timezone);
    const result = await sendPendingEmails(school.id);
    sent += result.sent;
    failed += result.failed;
  }
  return { schools: schools.length, sent, failed };
}

// ── Réglages et suivi (administrateur local) ─────────────────────────────────

export type EmailActivity = {
  enabled: boolean;
  pending: number;
  sent: number;
  failures: { id: string; recipientName: string; title: string; error: string; createdAt: Date; attempts: number }[];
};

export async function getEmailActivity(db: Db, actor: Actor): Promise<EmailActivity> {
  requireRole(actor, "admin");
  const school = await db.one<{ email_enabled: boolean }>("select email_enabled from schools where id = $1", [actor.schoolId]);
  const counts = await db.one<{ pending: string; sent: string }>(
    `select count(*) filter (where email_status = 'en_attente') as pending,
            count(*) filter (where email_status = 'envoye') as sent
       from notifications where school_id = $1`,
    [actor.schoolId],
  );
  const failures = await db.query<{ id: string; recipient_name: string; title: string; email_error: string | null; created_at: Date; email_attempts: number }>(
    `select n.id, m.display_name as recipient_name, n.title, n.email_error, n.created_at, n.email_attempts
       from notifications n join memberships m on m.id = n.recipient_id
      where n.school_id = $1 and (n.email_status = 'echec' or (n.email_status = 'en_attente' and n.email_error is not null))
      order by n.created_at desc limit 50`,
    [actor.schoolId],
  );
  return {
    enabled: school.email_enabled,
    pending: Number(counts.pending),
    sent: Number(counts.sent),
    failures: failures.map((f) => ({
      id: f.id,
      recipientName: f.recipient_name,
      title: f.title,
      error: f.email_error ?? "erreur inconnue",
      createdAt: f.created_at,
      attempts: f.email_attempts,
    })),
  };
}

export async function setEmailEnabled(db: Db, actor: Actor, enabled: boolean): Promise<void> {
  requireRole(actor, "admin");
  await db.query("update schools set email_enabled = $2, updated_at = now() where id = $1", [actor.schoolId, enabled]);
  if (!enabled) {
    // Les envois encore en attente sont abandonnés : ils restent lisibles dans l'application.
    await db.query("update notifications set email_status = 'non_envoye' where school_id = $1 and email_status = 'en_attente'", [actor.schoolId]);
  }
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, 'email_notifications', 'school', $3, $4)`,
    [actor.schoolId, actor.userId, actor.schoolId, JSON.stringify({ actif: enabled })],
  );
}

/** Remet en file les envois en échec (après correction de la configuration, par exemple). */
export async function retryFailedEmails(db: Db, actor: Actor): Promise<number> {
  requireRole(actor, "admin");
  const rows = await db.query(
    "update notifications set email_status = 'en_attente', email_attempts = 0 where school_id = $1 and email_status = 'echec' returning id",
    [actor.schoolId],
  );
  return rows.length;
}

/** Préférence personnelle : recevoir ou non les notifications par e-mail. */
export async function setMyEmailPreference(db: Db, actor: Actor, enabled: boolean): Promise<void> {
  await db.query("update memberships set email_notifications = $3, updated_at = now() where school_id = $1 and id = $2", [
    actor.schoolId,
    actor.memberId,
    enabled,
  ]);
}

export async function getMyEmailPreference(db: Db, actor: Actor): Promise<{ wanted: boolean; schoolEnabled: boolean }> {
  const row = await db.one<{ email_notifications: boolean; email_enabled: boolean }>(
    `select m.email_notifications, s.email_enabled
       from memberships m join schools s on s.id = m.school_id
      where m.school_id = $1 and m.id = $2`,
    [actor.schoolId, actor.memberId],
  );
  return { wanted: row.email_notifications, schoolEnabled: row.email_enabled };
}

export function canConfigureEmails(actor: Actor): boolean {
  return hasRole(actor, "admin");
}
