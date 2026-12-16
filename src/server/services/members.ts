// Membres de l'établissement : invitations, rôles, désactivation.

import { z } from "zod";
import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { conflit, introuvable, invalide } from "../errors";
import { ROLES, type Role } from "@/domain/referentiel";

export type Member = {
  id: string;
  email: string;
  displayName: string;
  roles: Role[];
  cycleIds: string[];
  status: "invite" | "actif" | "desactive";
  createdAt: Date;
  activatedAt: Date | null;
};

type MemberRow = {
  id: string;
  email: string;
  display_name: string;
  roles: Role[];
  cycle_ids: string[];
  status: Member["status"];
  created_at: Date;
  activated_at: Date | null;
};

const mapMember = (r: MemberRow): Member => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  roles: r.roles,
  cycleIds: r.cycle_ids,
  status: r.status,
  createdAt: r.created_at,
  activatedAt: r.activated_at,
});

export async function listMembers(db: Db, actor: Actor): Promise<Member[]> {
  const rows = await db.query<MemberRow>(
    `select id, email, display_name, roles, cycle_ids, status, created_at, activated_at
       from memberships where school_id = $1 order by display_name`,
    [actor.schoolId],
  );
  return rows.map(mapMember);
}

/** Annuaire minimal (nom + rôles) pour choisir coorganisateurs et accompagnateurs. */
export async function listDirectory(db: Db, actor: Actor): Promise<{ id: string; displayName: string; roles: Role[] }[]> {
  const rows = await db.query<{ id: string; display_name: string; roles: Role[] }>(
    `select id, display_name, roles from memberships
      where school_id = $1 and status <> 'desactive' order by display_name`,
    [actor.schoolId],
  );
  return rows.map((r) => ({ id: r.id, displayName: r.display_name, roles: r.roles }));
}

const memberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Adresse e-mail invalide.")),
  displayName: z.string().trim().min(2, "Indiquez le nom de la personne.").max(200),
  roles: z.array(z.enum(ROLES)).min(1, "Attribuez au moins un rôle."),
  cycleIds: z.array(z.uuid()).default([]),
});

async function checkCycles(db: Db, actor: Actor, cycleIds: string[]): Promise<string[]> {
  if (cycleIds.length === 0) return [];
  const rows = await db.query<{ id: string }>("select id from cycles where school_id = $1 and id = any($2)", [
    actor.schoolId,
    cycleIds,
  ]);
  return rows.map((r) => r.id);
}

async function audit(db: Db, actor: Actor, action: string, targetId: string, data: unknown): Promise<void> {
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, $3, 'membership', $4, $5)`,
    [actor.schoolId, actor.userId, action, targetId, JSON.stringify(data)],
  );
}

/**
 * Autorise une personne par son adresse professionnelle exacte. L'accès ne
 * devient effectif qu'à sa première connexion Microsoft, depuis la même
 * organisation que l'établissement.
 */
export async function inviteMember(db: Db, actor: Actor, input: z.input<typeof memberSchema>): Promise<string> {
  requireRole(actor, "admin");
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) throw invalide(parsed.error.issues[0]?.message ?? "Saisie invalide.");
  const data = parsed.data;
  const existing = await db.maybeOne("select id from memberships where school_id = $1 and email = $2", [
    actor.schoolId,
    data.email,
  ]);
  if (existing) throw conflit("Cette adresse est déjà autorisée dans l'établissement.");
  const cycleIds = data.roles.includes("direction_cycle") || data.roles.includes("vie_scolaire") ? await checkCycles(db, actor, data.cycleIds) : [];
  const row = await db.one<{ id: string }>(
    `insert into memberships (school_id, email, display_name, roles, cycle_ids, status, invited_by)
     values ($1, $2, $3, $4, $5, 'invite', $6) returning id`,
    [actor.schoolId, data.email, data.displayName, data.roles, cycleIds, actor.userId],
  );
  await audit(db, actor, "membre.invite", row.id, { email: data.email, roles: data.roles });
  return row.id;
}

const updateSchema = z.object({
  displayName: z.string().trim().min(2).max(200),
  roles: z.array(z.enum(ROLES)),
  cycleIds: z.array(z.uuid()).default([]),
  disabled: z.boolean().default(false),
});

export async function updateMember(
  db: Db,
  actor: Actor,
  memberId: string,
  input: z.input<typeof updateSchema>,
): Promise<void> {
  requireRole(actor, "admin");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) throw invalide(parsed.error.issues[0]?.message ?? "Saisie invalide.");
  const data = parsed.data;
  const current = await db.maybeOne<MemberRow & { user_id: string | null }>(
    `select id, email, display_name, roles, cycle_ids, status, created_at, activated_at, user_id
       from memberships where school_id = $1 and id = $2 for update`,
    [actor.schoolId, memberId],
  );
  if (!current) throw introuvable("Membre introuvable.");
  if (!data.disabled && data.roles.length === 0) throw invalide("Attribuez au moins un rôle.");

  // L'établissement doit toujours conserver un administrateur local actif.
  const losesAdmin = current.roles.includes("admin") && (data.disabled || !data.roles.includes("admin"));
  if (losesAdmin && current.status === "actif") {
    const others = await db.one<{ n: string }>(
      `select count(*) as n from memberships
        where school_id = $1 and id <> $2 and status = 'actif' and 'admin' = any(roles)`,
      [actor.schoolId, memberId],
    );
    if (Number(others.n) === 0) {
      throw conflit("Impossible : l'établissement doit conserver au moins un administrateur local actif.");
    }
  }

  const cycleIds = data.roles.includes("direction_cycle") || data.roles.includes("vie_scolaire") ? await checkCycles(db, actor, data.cycleIds) : [];
  const status = data.disabled ? "desactive" : current.user_id ? "actif" : "invite";
  await db.query(
    `update memberships
        set display_name = $3, roles = $4, cycle_ids = $5, status = $6, updated_at = now()
      where school_id = $1 and id = $2`,
    [actor.schoolId, memberId, data.displayName, data.roles, cycleIds, status],
  );
  const before = [...current.roles].sort().join(",");
  const after = [...data.roles].sort().join(",");
  if (before !== after || status !== current.status) {
    await audit(db, actor, "membre.droits_modifies", memberId, {
      avant: { roles: current.roles, statut: current.status },
      apres: { roles: data.roles, statut: status },
    });
  }
}

/** Retire une invitation qui n'a jamais été utilisée. */
export async function deleteInvitation(db: Db, actor: Actor, memberId: string): Promise<void> {
  requireRole(actor, "admin");
  const rows = await db.query(
    "delete from memberships where school_id = $1 and id = $2 and user_id is null and status = 'invite' returning id",
    [actor.schoolId, memberId],
  );
  if (rows.length === 0) throw conflit("Seule une invitation jamais utilisée peut être retirée.");
  await audit(db, actor, "membre.invitation_retiree", memberId, {});
}
