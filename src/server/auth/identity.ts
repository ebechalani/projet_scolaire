// Comptes, sessions et rattachement aux établissements (sans dépendance à Next.js).

import { createHash, randomBytes } from "node:crypto";
import type { Actor, Identity } from "../actor";
import { withDb, type Db } from "../db";
import { isPlatformAdminIdentity } from "../env";
import { ROLES, type Role } from "@/domain/referentiel";

export const SESSION_DURATION_HOURS = 12;

export type VerifiedProfile = {
  msTenantId: string;
  msObjectId: string;
  email: string;
  displayName: string;
};

export type MembershipSummary = {
  memberId: string;
  schoolId: string;
  schoolName: string;
  schoolStatus: "active" | "suspendue";
  roles: Role[];
};

export type SessionInfo = {
  sessionId: string;
  identity: Identity;
  /** Rattachements actifs de la personne (tous établissements confondus). */
  memberships: MembershipSummary[];
  /** Acteur dans l'établissement actif, s'il y en a un d'utilisable. */
  actor: Actor | null;
};

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Rattache les invitations en attente : même organisation Microsoft que l'école
 * ET adresse exactement égale à celle saisie par l'administrateur local.
 * Une simple appartenance au même domaine ne donne jamais accès.
 */
async function linkInvitations(db: Db, userId: string, profile: VerifiedProfile): Promise<void> {
  await db.query(
    `update memberships m
        set user_id = $1, status = 'actif', activated_at = now(), updated_at = now()
       from schools s
      where s.id = m.school_id
        and s.ms_tenant_id = $2
        and m.email = $3
        and m.user_id is null
        and m.status = 'invite'
        and not exists (select 1 from memberships x where x.school_id = m.school_id and x.user_id = $1)`,
    [userId, profile.msTenantId, profile.email.toLowerCase()],
  );
}

/** Crée ou met à jour le compte d'après l'identité vérifiée, puis ouvre une session. */
export async function signIn(profile: VerifiedProfile): Promise<{ token: string; userId: string }> {
  const token = randomBytes(32).toString("base64url");
  return withDb({ system: true }, async (db) => {
    const user = await db.one<{ id: string }>(
      `insert into users (ms_tenant_id, ms_object_id, email, display_name, last_login_at)
       values ($1, $2, $3, $4, now())
       on conflict (ms_tenant_id, ms_object_id)
       do update set email = excluded.email, display_name = excluded.display_name, last_login_at = now()
       returning id`,
      [profile.msTenantId, profile.msObjectId, profile.email.toLowerCase(), profile.displayName],
    );
    await linkInvitations(db, user.id, profile);
    await db.query(
      `insert into sessions (token_hash, user_id, expires_at)
       values ($1, $2, now() + make_interval(hours => $3))`,
      [hashToken(token), user.id, SESSION_DURATION_HOURS],
    );
    await db.query("delete from sessions where expires_at < now() - interval '1 day'");
    return { token, userId: user.id };
  });
}

export async function signOut(token: string): Promise<void> {
  await withDb({ system: true }, (db) => db.query("delete from sessions where token_hash = $1", [hashToken(token)]));
}

type SessionRow = {
  session_id: string;
  active_school_id: string | null;
  user_id: string;
  email: string;
  display_name: string;
  ms_tenant_id: string;
  ms_object_id: string;
};

type MembershipRow = {
  member_id: string;
  school_id: string;
  school_name: string;
  school_status: "active" | "suspendue";
  timezone: string;
  brand_color: string;
  reminder_delay_days: number;
  has_logo: boolean;
  roles: string[];
  cycle_ids: string[];
  member_name: string;
  member_email: string;
};

/**
 * Résout une session à chaque requête : identité, rattachements à jour, rôle
 * local et état de l'école. Un rôle retiré ou une école suspendue prend effet
 * immédiatement.
 */
export async function resolveSession(token: string, options: { relink?: boolean } = {}): Promise<SessionInfo | null> {
  return withDb({ system: true }, async (db) => {
    const session = await db.maybeOne<SessionRow>(
      `select s.id as session_id, s.active_school_id, u.id as user_id, u.email, u.display_name,
              u.ms_tenant_id, u.ms_object_id
         from sessions s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now()`,
      [hashToken(token)],
    );
    if (!session) return null;

    if (options.relink) {
      await linkInvitations(db, session.user_id, {
        msTenantId: session.ms_tenant_id,
        msObjectId: session.ms_object_id,
        email: session.email,
        displayName: session.display_name,
      });
    }

    const rows = await db.query<MembershipRow>(
      `select m.id as member_id, m.school_id, sc.name as school_name, sc.status as school_status,
              sc.timezone, sc.brand_color, sc.reminder_delay_days, (sc.logo_data is not null) as has_logo,
              m.roles, m.cycle_ids, m.display_name as member_name, m.email as member_email
         from memberships m join schools sc on sc.id = m.school_id
        where m.user_id = $1 and m.status = 'actif'
        order by sc.name`,
      [session.user_id],
    );

    const usable = rows.filter((r) => r.school_status === "active");
    let active = usable.find((r) => r.school_id === session.active_school_id) ?? null;
    if (!active && usable.length === 1) {
      active = usable[0];
    }
    if ((active?.school_id ?? null) !== session.active_school_id) {
      await db.query("update sessions set active_school_id = $2 where id = $1", [
        session.session_id,
        active?.school_id ?? null,
      ]);
    }
    await db.query(
      "update sessions set last_seen_at = now() where id = $1 and last_seen_at < now() - interval '5 minutes'",
      [session.session_id],
    );

    const identity: Identity = {
      userId: session.user_id,
      email: session.email,
      displayName: session.display_name,
      msTenantId: session.ms_tenant_id,
      msObjectId: session.ms_object_id,
      platformAdmin: isPlatformAdminIdentity(session.ms_tenant_id, session.ms_object_id),
    };

    const toRoles = (roles: string[]) => roles.filter((r): r is Role => (ROLES as readonly string[]).includes(r));

    const actor: Actor | null = active
      ? {
          userId: session.user_id,
          memberId: active.member_id,
          schoolId: active.school_id,
          displayName: active.member_name,
          email: active.member_email,
          roles: toRoles(active.roles),
          cycleIds: active.cycle_ids,
          school: {
            id: active.school_id,
            name: active.school_name,
            timezone: active.timezone,
            brandColor: active.brand_color,
            reminderDelayDays: active.reminder_delay_days,
            hasLogo: active.has_logo,
          },
        }
      : null;

    return {
      sessionId: session.session_id,
      identity,
      memberships: rows.map((r) => ({
        memberId: r.member_id,
        schoolId: r.school_id,
        schoolName: r.school_name,
        schoolStatus: r.school_status,
        roles: toRoles(r.roles),
      })),
      actor,
    };
  });
}

/** Choix explicite de l'espace actif : uniquement parmi les rattachements actifs. */
export async function selectActiveSchool(token: string, schoolId: string): Promise<boolean> {
  return withDb({ system: true }, async (db) => {
    const rows = await db.query(
      `update sessions s set active_school_id = $2
        where s.token_hash = $1 and s.expires_at > now()
          and exists (
            select 1 from memberships m join schools sc on sc.id = m.school_id
             where m.user_id = s.user_id and m.school_id = $2
               and m.status = 'actif' and sc.status = 'active')
        returning s.id`,
      [hashToken(token), schoolId],
    );
    return rows.length === 1;
  });
}
