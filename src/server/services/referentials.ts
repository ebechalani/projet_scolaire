// Paramétrage de l'établissement : identité, années, structure, listes, devises.

import { z } from "zod";
import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { conflit, introuvable, invalide } from "../errors";
import { isIsoDate } from "@/domain/dates";
import { REF_KINDS, isValidTimezone, type RefKind } from "@/domain/referentiel";

export type SchoolYear = { id: string; label: string; startDate: string; endDate: string; isCurrent: boolean };
export type Cycle = { id: string; name: string; sort: number };
export type Level = { id: string; cycleId: string; name: string; sort: number };
export type SchoolClass = { id: string; levelId: string; name: string; active: boolean; sort: number };
export type RefItem = { id: string; kind: RefKind; label: string; description: string | null; active: boolean; sort: number };
export type Currency = { code: string; label: string; active: boolean };

export type Referentials = {
  years: SchoolYear[];
  cycles: Cycle[];
  levels: Level[];
  classes: SchoolClass[];
  items: RefItem[];
  currencies: Currency[];
};

/** Lecture ouverte à tout membre de l'établissement (nécessaire à la saisie des fiches). */
export async function loadReferentials(db: Db, actor: Actor): Promise<Referentials> {
  const s = [actor.schoolId];
  // Requêtes séquentielles : une transaction n'exécute qu'une requête à la fois.
  const years = await db.query<{ id: string; label: string; start_date: string; end_date: string; is_current: boolean }>(
    "select id, label, start_date, end_date, is_current from school_years where school_id = $1 order by start_date desc",
    s,
  );
  const cycles = await db.query<Cycle>("select id, name, sort from cycles where school_id = $1 order by sort, name", s);
  const levels = await db.query<{ id: string; cycle_id: string; name: string; sort: number }>(
    "select id, cycle_id, name, sort from levels where school_id = $1 order by sort, name",
    s,
  );
  const classes = await db.query<{ id: string; level_id: string; name: string; active: boolean; sort: number }>(
    "select id, level_id, name, active, sort from classes where school_id = $1 order by sort, name",
    s,
  );
  const items = await db.query<RefItem>(
    "select id, kind, label, description, active, sort from ref_items where school_id = $1 order by kind, sort, label",
    s,
  );
  const currencies = await db.query<Currency>(
    "select code, label, active from currencies where school_id = $1 order by sort, code",
    s,
  );
  return {
    years: years.map((y) => ({
      id: y.id,
      label: y.label,
      startDate: y.start_date,
      endDate: y.end_date,
      isCurrent: y.is_current,
    })),
    cycles,
    levels: levels.map((l) => ({ id: l.id, cycleId: l.cycle_id, name: l.name, sort: l.sort })),
    classes: classes.map((c) => ({ id: c.id, levelId: c.level_id, name: c.name, active: c.active, sort: c.sort })),
    items,
    currencies,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}
function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23503";
}

async function guard<T>(db: Db, fn: () => Promise<T>, duplicateMessage: string, usedMessage?: string): Promise<T> {
  await db.query("savepoint parametrage");
  try {
    const result = await fn();
    await db.query("release savepoint parametrage");
    return result;
  } catch (error) {
    await db.query("rollback to savepoint parametrage");
    if (isUniqueViolation(error)) throw conflit(duplicateMessage);
    if (isForeignKeyViolation(error) && usedMessage) throw conflit(usedMessage);
    throw error;
  }
}

async function audit(db: Db, actor: Actor, action: string, data: unknown): Promise<void> {
  await db.query(
    "insert into audit_log (school_id, actor_user_id, action, target_type, data) values ($1, $2, $3, 'parametrage', $4)",
    [actor.schoolId, actor.userId, action, JSON.stringify(data)],
  );
}

const name = (label: string) => z.string().trim().min(1, `${label} : champ requis.`).max(200);

// ── Établissement ────────────────────────────────────────────────────────────

const settingsSchema = z.object({
  name: name("Nom de l'établissement"),
  timezone: z.string().refine(isValidTimezone, "Fuseau horaire inconnu."),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide (format #RRGGBB)."),
  reminderDelayDays: z.number().int().min(0).max(60),
  contactEmail: z.string().trim().max(200).default(""),
  contactPhone: z.string().trim().max(50).default(""),
  address: z.string().trim().max(500).default(""),
});

export type SchoolSettings = z.output<typeof settingsSchema>;

export async function getSchoolSettings(db: Db, actor: Actor): Promise<SchoolSettings & { hasLogo: boolean }> {
  const row = await db.one<{
    name: string;
    timezone: string;
    brand_color: string;
    reminder_delay_days: number;
    contact_email: string | null;
    contact_phone: string | null;
    address: string | null;
    has_logo: boolean;
  }>(
    `select name, timezone, brand_color, reminder_delay_days, contact_email, contact_phone, address,
            (logo_data is not null) as has_logo
       from schools where id = $1`,
    [actor.schoolId],
  );
  return {
    name: row.name,
    timezone: row.timezone,
    brandColor: row.brand_color,
    reminderDelayDays: row.reminder_delay_days,
    contactEmail: row.contact_email ?? "",
    contactPhone: row.contact_phone ?? "",
    address: row.address ?? "",
    hasLogo: row.has_logo,
  };
}

export async function updateSchoolSettings(db: Db, actor: Actor, input: z.input<typeof settingsSchema>): Promise<void> {
  requireRole(actor, "admin");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw invalide(parsed.error.issues[0]?.message ?? "Saisie invalide.");
  const d = parsed.data;
  await db.query(
    `update schools
        set name = $2, timezone = $3, brand_color = $4, reminder_delay_days = $5,
            contact_email = nullif($6, ''), contact_phone = nullif($7, ''), address = nullif($8, ''),
            updated_at = now()
      where id = $1`,
    [actor.schoolId, d.name, d.timezone, d.brandColor, d.reminderDelayDays, d.contactEmail, d.contactPhone, d.address],
  );
  // Les créneaux absolus dépendent du fuseau : on les recalcule.
  await db.query(
    `update projects p
        set starts_at = ((p.start_date + coalesce(p.start_time, time '00:00'))::timestamp at time zone $2),
            ends_at = case when p.end_time is not null
                           then ((coalesce(p.end_date, p.start_date) + p.end_time)::timestamp at time zone $2)
                           else ((coalesce(p.end_date, p.start_date) + 1)::timestamp at time zone $2) end
      where p.school_id = $1 and p.start_date is not null`,
    [actor.schoolId, d.timezone],
  );
  await audit(db, actor, "etablissement.parametres", { nom: d.name, fuseau: d.timezone });
}

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const LOGO_MAX_BYTES = 300 * 1024;

export async function setLogo(db: Db, actor: Actor, logo: { data: Buffer; mime: string } | null): Promise<void> {
  requireRole(actor, "admin");
  if (logo) {
    if (!LOGO_TYPES.includes(logo.mime)) throw invalide("Le logo doit être une image PNG, JPEG ou WebP.");
    if (logo.data.length > LOGO_MAX_BYTES) throw invalide("Le logo ne doit pas dépasser 300 Ko.");
  }
  await db.query("update schools set logo_data = $2, logo_mime = $3, updated_at = now() where id = $1", [
    actor.schoolId,
    logo?.data ?? null,
    logo?.mime ?? null,
  ]);
}

export async function getLogo(db: Db, actor: Actor): Promise<{ data: Buffer; mime: string } | null> {
  const row = await db.maybeOne<{ logo_data: Buffer | null; logo_mime: string | null }>(
    "select logo_data, logo_mime from schools where id = $1",
    [actor.schoolId],
  );
  if (!row?.logo_data || !row.logo_mime) return null;
  return { data: row.logo_data, mime: row.logo_mime };
}

// ── Années scolaires ─────────────────────────────────────────────────────────

export async function saveSchoolYear(
  db: Db,
  actor: Actor,
  input: { id?: string; label: string; startDate: string; endDate: string; isCurrent: boolean },
): Promise<void> {
  requireRole(actor, "admin");
  const label = input.label.trim();
  if (!label) throw invalide("Indiquez le libellé de l'année scolaire.");
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate) || input.endDate <= input.startDate) {
    throw invalide("Les dates de l'année scolaire sont invalides.");
  }
  await guard(
    db,
    async () => {
      if (input.isCurrent) {
        await db.query("update school_years set is_current = false where school_id = $1", [actor.schoolId]);
      }
      if (input.id) {
        const rows = await db.query(
          `update school_years set label = $3, start_date = $4, end_date = $5, is_current = $6
            where school_id = $1 and id = $2 returning id`,
          [actor.schoolId, input.id, label, input.startDate, input.endDate, input.isCurrent],
        );
        if (rows.length === 0) throw introuvable();
      } else {
        await db.query(
          "insert into school_years (school_id, label, start_date, end_date, is_current) values ($1, $2, $3, $4, $5)",
          [actor.schoolId, label, input.startDate, input.endDate, input.isCurrent],
        );
      }
    },
    "Une année scolaire porte déjà ce libellé.",
  );
}

export async function deleteSchoolYear(db: Db, actor: Actor, id: string): Promise<void> {
  requireRole(actor, "admin");
  await guard(
    db,
    () => db.query("delete from school_years where school_id = $1 and id = $2", [actor.schoolId, id]),
    "",
    "Cette année scolaire est utilisée par des fiches : elle ne peut pas être supprimée.",
  );
}

// ── Cycles, niveaux, classes ─────────────────────────────────────────────────

export async function saveCycle(db: Db, actor: Actor, input: { id?: string; name: string }): Promise<void> {
  requireRole(actor, "admin");
  const value = name("Nom du cycle").safeParse(input.name);
  if (!value.success) throw invalide(value.error.issues[0].message);
  await guard(
    db,
    async () => {
      if (input.id) {
        await db.query("update cycles set name = $3 where school_id = $1 and id = $2", [
          actor.schoolId,
          input.id,
          value.data,
        ]);
      } else {
        await db.query(
          `insert into cycles (school_id, name, sort)
           values ($1, $2, (select coalesce(max(sort), -1) + 1 from cycles where school_id = $1))`,
          [actor.schoolId, value.data],
        );
      }
    },
    "Un cycle porte déjà ce nom.",
  );
}

export async function saveLevel(
  db: Db,
  actor: Actor,
  input: { id?: string; cycleId: string; name: string },
): Promise<void> {
  requireRole(actor, "admin");
  const value = name("Nom du niveau").safeParse(input.name);
  if (!value.success) throw invalide(value.error.issues[0].message);
  await guard(
    db,
    async () => {
      if (input.id) {
        await db.query("update levels set name = $3, cycle_id = $4 where school_id = $1 and id = $2", [
          actor.schoolId,
          input.id,
          value.data,
          input.cycleId,
        ]);
      } else {
        await db.query(
          `insert into levels (school_id, cycle_id, name, sort)
           values ($1, $2, $3, (select coalesce(max(sort), -1) + 1 from levels where school_id = $1))`,
          [actor.schoolId, input.cycleId, value.data],
        );
      }
    },
    "Un niveau porte déjà ce nom.",
    "Cycle inconnu.",
  );
}

export async function saveClass(
  db: Db,
  actor: Actor,
  input: { id?: string; levelId: string; name: string; active?: boolean },
): Promise<void> {
  requireRole(actor, "admin");
  const value = name("Nom de la classe").safeParse(input.name);
  if (!value.success) throw invalide(value.error.issues[0].message);
  await guard(
    db,
    async () => {
      if (input.id) {
        await db.query("update classes set name = $3, level_id = $4, active = $5 where school_id = $1 and id = $2", [
          actor.schoolId,
          input.id,
          value.data,
          input.levelId,
          input.active ?? true,
        ]);
      } else {
        await db.query(
          `insert into classes (school_id, level_id, name, sort)
           values ($1, $2, $3, (select coalesce(max(sort), -1) + 1 from classes where school_id = $1))`,
          [actor.schoolId, input.levelId, value.data],
        );
      }
    },
    "Une classe porte déjà ce nom.",
    "Niveau inconnu.",
  );
}

export async function deleteStructure(
  db: Db,
  actor: Actor,
  kind: "cycle" | "level" | "class",
  id: string,
): Promise<void> {
  requireRole(actor, "admin");
  const table = kind === "cycle" ? "cycles" : kind === "level" ? "levels" : "classes";
  await guard(
    db,
    () => db.query(`delete from ${table} where school_id = $1 and id = $2`, [actor.schoolId, id]),
    "",
    "Cet élément est utilisé par des fiches ou des règles : désactivez-le plutôt que de le supprimer.",
  );
}

// ── Listes simples ───────────────────────────────────────────────────────────

export async function saveRefItem(
  db: Db,
  actor: Actor,
  input: { id?: string; kind: string; label: string; description?: string; active?: boolean },
): Promise<void> {
  requireRole(actor, "admin");
  if (!(REF_KINDS as readonly string[]).includes(input.kind)) throw invalide("Liste inconnue.");
  const value = name("Libellé").safeParse(input.label);
  if (!value.success) throw invalide(value.error.issues[0].message);
  const description = (input.description ?? "").trim().slice(0, 1000) || null;
  await guard(
    db,
    async () => {
      if (input.id) {
        await db.query(
          "update ref_items set label = $3, description = $4, active = $5 where school_id = $1 and id = $2 and kind = $6",
          [actor.schoolId, input.id, value.data, description, input.active ?? true, input.kind],
        );
      } else {
        await db.query(
          `insert into ref_items (school_id, kind, label, description, sort)
           values ($1, $2, $3, $4, (select coalesce(max(sort), -1) + 1 from ref_items where school_id = $1 and kind = $2))`,
          [actor.schoolId, input.kind, value.data, description],
        );
      }
    },
    "Cet élément existe déjà dans la liste.",
  );
}

export async function deleteRefItem(db: Db, actor: Actor, id: string): Promise<void> {
  requireRole(actor, "admin");
  await guard(
    db,
    () => db.query("delete from ref_items where school_id = $1 and id = $2", [actor.schoolId, id]),
    "",
    "Cet élément est utilisé par des fiches : désactivez-le plutôt que de le supprimer.",
  );
}

// ── Devises ──────────────────────────────────────────────────────────────────

export async function saveCurrency(
  db: Db,
  actor: Actor,
  input: { code: string; label: string; active?: boolean },
): Promise<void> {
  requireRole(actor, "admin");
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw invalide("Le code de la devise comporte trois lettres (par exemple USD).");
  const label = input.label.trim() || code;
  await db.query(
    `insert into currencies (school_id, code, label, active, sort)
     values ($1, $2, $3, $4, (select coalesce(max(sort), -1) + 1 from currencies where school_id = $1))
     on conflict (school_id, code) do update set label = excluded.label, active = excluded.active`,
    [actor.schoolId, code, label, input.active ?? true],
  );
}

export async function deleteCurrency(db: Db, actor: Actor, code: string): Promise<void> {
  requireRole(actor, "admin");
  await guard(
    db,
    () => db.query("delete from currencies where school_id = $1 and code = $2", [actor.schoolId, code]),
    "",
    "Cette devise est utilisée dans des budgets : désactivez-la plutôt que de la supprimer.",
  );
}
