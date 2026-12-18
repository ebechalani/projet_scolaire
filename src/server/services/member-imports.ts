// Import groupé de membres : une proposition temporaire (liste collée ou groupe
// Microsoft 365), puis une confirmation explicite par l'administrateur local.
// Rien n'accorde d'accès avant cette confirmation, et l'autorisation reste
// nominative : chaque personne retenue reçoit sa propre ligne, comme si elle
// avait été saisie à la main.

import { z } from "zod";
import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide } from "../errors";
import { IMPORT_MAX_ENTRIES, isEmail, parseMemberList, type ImportEntry } from "@/domain/import-membres";
import { ROLES, type Role } from "@/domain/referentiel";
import type { DirectoryGroup } from "../microsoft/graph";

/** Durée de vie d'une proposition non confirmée. */
export const IMPORT_TTL_MINUTES = 60;

export type MemberImport = {
  id: string;
  source: "liste" | "microsoft";
  label: string;
  groups: DirectoryGroup[];
  entries: (ImportEntry & { alreadyMember: boolean })[];
  skipped: number;
  expiresAt: Date;
};

async function purge(db: Db, actor: Actor): Promise<void> {
  await db.query("delete from member_imports where school_id = $1 and expires_at < now()", [actor.schoolId]);
}

/** Organisation Microsoft de l'établissement : l'annuaire lu doit être le sien. */
export async function schoolTenant(db: Db, actor: Actor): Promise<string> {
  const row = await db.one<{ ms_tenant_id: string }>("select ms_tenant_id from schools where id = $1", [actor.schoolId]);
  return row.ms_tenant_id.toLowerCase();
}

function sanitizeEntries(entries: ImportEntry[]): ImportEntry[] {
  const seen = new Set<string>();
  const clean: ImportEntry[] = [];
  for (const e of entries) {
    const email = String(e.email ?? "").trim().toLowerCase();
    const displayName = String(e.displayName ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!isEmail(email) || seen.has(email)) continue;
    seen.add(email);
    clean.push({ email, displayName: displayName.length >= 2 ? displayName : email });
  }
  return clean;
}

async function create(
  db: Db,
  actor: Actor,
  input: { source: MemberImport["source"]; label: string; groups?: DirectoryGroup[]; entries?: ImportEntry[]; skipped?: number },
): Promise<string> {
  requireRole(actor, "admin");
  await purge(db, actor);
  // Une seule proposition en cours par administrateur : la précédente est abandonnée.
  await db.query("delete from member_imports where school_id = $1 and created_by = $2", [actor.schoolId, actor.memberId]);
  const row = await db.one<{ id: string }>(
    `insert into member_imports (school_id, created_by, source, label, groups, entries, skipped, expires_at)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, now() + make_interval(mins => $8))
     returning id`,
    [
      actor.schoolId,
      actor.memberId,
      input.source,
      input.label.slice(0, 200),
      JSON.stringify(input.groups ?? []),
      JSON.stringify(input.entries ?? []),
      input.skipped ?? 0,
      IMPORT_TTL_MINUTES,
    ],
  );
  return row.id;
}

/** Proposition à partir d'une liste collée (une personne par ligne). */
export async function createListImport(db: Db, actor: Actor, text: string): Promise<string> {
  requireRole(actor, "admin");
  if (text.length > 100_000) throw invalide("La liste est trop longue.");
  const { entries, rejected } = parseMemberList(text);
  if (entries.length === 0) throw invalide("Aucune adresse lisible dans cette liste. Collez une adresse par ligne.");
  if (entries.length > IMPORT_MAX_ENTRIES) {
    throw invalide(`La liste compte ${entries.length} adresses : ${IMPORT_MAX_ENTRIES} au plus par import.`);
  }
  return create(db, actor, { source: "liste", label: "Liste collée", entries, skipped: rejected.length });
}

/** Proposition de groupes Microsoft 365 parmi lesquels choisir. */
export async function createGroupChoiceImport(db: Db, actor: Actor, label: string, groups: DirectoryGroup[]): Promise<string> {
  return create(db, actor, { source: "microsoft", label, groups: groups.slice(0, 200) });
}

/** Proposition des membres d'un groupe Microsoft 365. */
export async function createGroupMembersImport(
  db: Db,
  actor: Actor,
  group: DirectoryGroup,
  members: { entries: ImportEntry[]; skipped: number },
): Promise<string> {
  const entries = sanitizeEntries(members.entries);
  if (entries.length > IMPORT_MAX_ENTRIES) throw invalide(`Ce groupe compte plus de ${IMPORT_MAX_ENTRIES} membres.`);
  return create(db, actor, {
    source: "microsoft",
    label: `Groupe Microsoft 365 « ${group.name} »`,
    entries,
    skipped: members.skipped + (members.entries.length - entries.length),
  });
}

type ImportRow = {
  id: string;
  source: MemberImport["source"];
  label: string;
  groups: DirectoryGroup[];
  entries: ImportEntry[];
  skipped: number;
  expires_at: Date;
};

async function load(db: Db, actor: Actor, importId: string, lock = false): Promise<ImportRow> {
  requireRole(actor, "admin");
  if (!z.uuid().safeParse(importId).success) throw introuvable("Cette proposition d'import n'existe plus.");
  const row = await db.maybeOne<ImportRow>(
    `select id, source, label, groups, entries, skipped, expires_at
       from member_imports
      where school_id = $1 and id = $2 and created_by = $3 and expires_at > now()${lock ? " for update" : ""}`,
    [actor.schoolId, importId, actor.memberId],
  );
  if (!row) throw introuvable("Cette proposition d'import n'existe plus ou a expiré. Recommencez l'import.");
  return row;
}

export async function getImport(db: Db, actor: Actor, importId: string): Promise<MemberImport> {
  const row = await load(db, actor, importId);
  const emails = row.entries.map((e) => e.email);
  const known = new Set(
    emails.length === 0
      ? []
      : (await db.query<{ email: string }>("select email from memberships where school_id = $1 and email = any($2)", [actor.schoolId, emails])).map(
          (r) => r.email,
        ),
  );
  return {
    id: row.id,
    source: row.source,
    label: row.label,
    groups: row.groups,
    entries: row.entries.map((e) => ({ ...e, alreadyMember: known.has(e.email) })),
    skipped: row.skipped,
    expiresAt: row.expires_at,
  };
}

const confirmSchema = z.object({
  emails: z.array(z.string()).min(1, "Cochez au moins une personne."),
  roles: z.array(z.enum(ROLES)).min(1, "Attribuez au moins un rôle."),
  cycleIds: z.array(z.uuid()).default([]),
});

export type ImportResult = { created: number; alreadyMembers: number };

/**
 * Autorise les personnes cochées, avec les mêmes rôles pour toutes. Seules les
 * adresses présentes dans la proposition sont acceptées ; une adresse déjà
 * autorisée n'est ni modifiée ni comptée comme créée.
 */
export async function confirmImport(
  db: Db,
  actor: Actor,
  importId: string,
  input: { emails: string[]; roles: string[]; cycleIds?: string[] },
): Promise<ImportResult> {
  const row = await load(db, actor, importId, true);
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) throw invalide(parsed.error.issues[0]?.message ?? "Saisie invalide.");
  const roles = parsed.data.roles as Role[];
  const wanted = new Set(parsed.data.emails.map((e) => e.trim().toLowerCase()));
  const chosen = row.entries.filter((e) => wanted.has(e.email));
  if (chosen.length === 0) throw invalide("Cochez au moins une personne.");

  const cycleIds =
    roles.includes("direction_cycle") || roles.includes("vie_scolaire")
      ? (await db.query<{ id: string }>("select id from cycles where school_id = $1 and id = any($2)", [actor.schoolId, parsed.data.cycleIds])).map((r) => r.id)
      : [];

  let created = 0;
  let alreadyMembers = 0;
  for (const entry of chosen) {
    const inserted = await db.maybeOne<{ id: string }>(
      `insert into memberships (school_id, email, display_name, roles, cycle_ids, status, invited_by)
       select $1, $2, $3, $4, $5, 'invite', $6
        where not exists (select 1 from memberships where school_id = $1 and email = $2)
       returning id`,
      [actor.schoolId, entry.email, entry.displayName, roles, cycleIds, actor.userId],
    );
    if (!inserted) {
      alreadyMembers++;
      continue;
    }
    created++;
    await db.query(
      `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
       values ($1, $2, 'membre.invite', 'membership', $3, $4)`,
      [actor.schoolId, actor.userId, inserted.id, JSON.stringify({ email: entry.email, roles, import: row.source })],
    );
  }
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, 'membre.import', 'member_import', $3, $4)`,
    [actor.schoolId, actor.userId, row.id, JSON.stringify({ source: row.source, origine: row.label, autorises: created, deja_autorises: alreadyMembers, roles })],
  );
  await db.query("delete from member_imports where school_id = $1 and id = $2", [actor.schoolId, row.id]);
  return { created, alreadyMembers };
}

/** Abandonne une proposition : la liste lue est supprimée aussitôt. */
export async function discardImport(db: Db, actor: Actor, importId: string): Promise<void> {
  requireRole(actor, "admin");
  if (!z.uuid().safeParse(importId).success) return;
  await db.query("delete from member_imports where school_id = $1 and id = $2 and created_by = $3", [actor.schoolId, importId, actor.memberId]);
}

/** Tâche quotidienne : supprime les propositions expirées de l'établissement. */
export async function purgeExpiredImports(db: Db, schoolId: string): Promise<void> {
  await db.query("delete from member_imports where school_id = $1 and expires_at < now()", [schoolId]);
}
