// Vie scolaire : cours perturbés par les actions déposées, à traiter par les
// CPE. Un remplacement n'est jamais « prévu » sans qu'une personne l'ait indiqué.

import { hasRole, type Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { notify } from "./notifications";
import { addDays, formatDateLong, formatPeriod, formatTime, normalizeTime, todayIn } from "@/domain/dates";
import { perturbationSignature, type FicheData, type Perturbation } from "@/domain/fiche";
import {
  ACTION_TYPE_LABELS,
  HANDLING_STATUSES,
  HANDLING_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
  type ActionType,
  type HandlingStatus,
  type ProjectStatus,
} from "@/domain/referentiel";

export type DisruptionLine = {
  id: string;
  when: string;
  className: string;
  teacher: string;
  subject: string;
  needsReplacement: boolean;
  note: string;
  /** null = à traiter. */
  handling: { status: HandlingStatus; note: string; byName: string; at: Date } | null;
};

export type DisruptedProject = {
  projectId: string;
  title: string;
  typeLabel: string;
  period: string;
  statusLabel: string;
  /** Vrai une fois la fiche validée ; sinon l'action reste prévisionnelle. */
  confirmed: boolean;
  organizerName: string;
  /** Personnels mobilisés par l'action (donc absents de leurs autres cours). */
  staff: string[];
  classNames: string[];
  coursPerturbes: string;
  remplacements: string;
  lines: DisruptionLine[];
  pending: number;
};

const VIEWER_ROLES = ["vie_scolaire", "chef_etablissement", "proviseur_adjoint", "direction_cycle", "admin"] as const;
/** Rôles qui suivent tous les cycles, même si la personne est aussi CPE de certains cycles. */
const ALL_CYCLES_ROLES = ["chef_etablissement", "proviseur_adjoint", "admin"] as const;

export function canViewVieScolaire(actor: Actor): boolean {
  return hasRole(actor, ...VIEWER_ROLES);
}

type Row = {
  id: string;
  title: string;
  action_type: ActionType | null;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  details: Partial<FicheData>;
  organizer_name: string;
  class_names: string[];
  cycle_ids: string[];
  staff: string[];
};

const SQL_PROJECTS = `
  select p.id, p.title, p.action_type, p.status, p.start_date, p.end_date, p.start_time, p.end_time, p.details,
         o.display_name as organizer_name,
         (select coalesce(array_agg(c.name order by c.sort, c.name), '{}')
            from project_classes pc join classes c on c.id = pc.class_id where pc.project_id = p.id) as class_names,
         (select coalesce(array_agg(distinct l.cycle_id), '{}')
            from project_classes pc join classes c on c.id = pc.class_id join levels l on l.id = c.level_id
           where pc.project_id = p.id) as cycle_ids,
         (select coalesce(array_agg(distinct m.display_name), '{}')
            from project_people pp join memberships m on m.id = pp.member_id where pp.project_id = p.id) as staff
    from projects p join memberships o on o.id = p.organizer_id
   where p.school_id = $1
     and p.current_version > 0
     and p.status in ('deposee', 'a_completer', 'en_revision', 'validee')`;

function hasDisruptions(details: Partial<FicheData>): boolean {
  return (details.perturbations?.length ?? 0) > 0 || !!details.coursPerturbes?.trim() || !!details.remplacements?.trim();
}

function coversCycles(memberCycles: string[], projectCycles: string[]): boolean {
  return memberCycles.length === 0 || projectCycles.length === 0 || projectCycles.some((id) => memberCycles.includes(id));
}

/** Actions déposées qui perturbent des cours, à partir d'aujourd'hui (ou d'une date donnée). */
export async function listDisruptions(db: Db, actor: Actor, options: { from?: string } = {}): Promise<DisruptedProject[]> {
  if (!canViewVieScolaire(actor)) throw refuse("Cette page est réservée à la vie scolaire et à la direction.");
  const from = options.from ?? addDays(todayIn(actor.school.timezone), -7);
  const rows = await db.query<Row>(`${SQL_PROJECTS} and coalesce(p.end_date, p.start_date) >= $2::date order by p.start_date, p.title`, [
    actor.schoolId,
    from,
  ]);
  // Un CPE rattaché à certains cycles ne voit que les actions qui les concernent.
  const scoped = hasRole(actor, "vie_scolaire") && !hasRole(actor, ...ALL_CYCLES_ROLES) ? actor.cycleIds : [];
  const visible = rows.filter((r) => hasDisruptions(r.details) && coversCycles(scoped, r.cycle_ids));
  if (visible.length === 0) return [];

  const handlings = await db.query<{
    project_id: string;
    disruption_id: string;
    signature: string;
    status: HandlingStatus;
    note: string | null;
    handled_by_name: string;
    handled_at: Date;
  }>(
    `select project_id, disruption_id, signature, status, note, handled_by_name, handled_at
       from disruption_handlings where school_id = $1 and project_id = any($2)`,
    [actor.schoolId, visible.map((r) => r.id)],
  );
  const perturbations = visible.flatMap((r) => r.details.perturbations ?? []);
  const names: Record<string, string> = {};
  for (const m of await db.query<{ id: string; display_name: string }>(
    "select id, display_name from memberships where school_id = $1 and id = any($2)",
    [actor.schoolId, perturbations.flatMap((p) => (p.teacherId ? [p.teacherId] : []))],
  )) names[m.id] = m.display_name;
  for (const c of await db.query<{ id: string; name: string }>("select id, name from classes where school_id = $1 and id = any($2)", [
    actor.schoolId,
    perturbations.flatMap((p) => (p.classId ? [p.classId] : [])),
  ])) names[c.id] = c.name;

  return visible.map((r) => {
    const lines = (r.details.perturbations ?? []).map((p: Perturbation): DisruptionLine => {
      // Un traitement ne vaut que pour le contenu qu'il a examiné.
      const h = handlings.find((x) => x.project_id === r.id && x.disruption_id === p.id && x.signature === perturbationSignature(p)) ?? null;
      return {
        id: p.id,
        when: p.date
          ? `${formatDateLong(p.date)}${p.startTime && p.endTime ? `, de ${formatTime(p.startTime)} à ${formatTime(p.endTime)}` : ""}`
          : "date à préciser",
        className: p.classId ? (names[p.classId] ?? "") : "",
        teacher: (p.teacherId ? names[p.teacherId] : "") || p.teacherName,
        subject: p.subject,
        needsReplacement: p.needsReplacement,
        note: p.note,
        handling: h ? { status: h.status, note: h.note ?? "", byName: h.handled_by_name, at: h.handled_at } : null,
      };
    });
    return {
      projectId: r.id,
      title: r.title || "(sans titre)",
      typeLabel: r.action_type ? ACTION_TYPE_LABELS[r.action_type] : "",
      period: formatPeriod(r.start_date, r.end_date, normalizeTime(r.start_time), normalizeTime(r.end_time)),
      statusLabel: r.status === "validee" ? PROJECT_STATUS_LABELS.validee : "Prévisionnel — en attente de validation",
      confirmed: r.status === "validee",
      organizerName: r.organizer_name,
      staff: r.staff.filter((name) => name !== r.organizer_name),
      classNames: r.class_names,
      coursPerturbes: r.details.coursPerturbes?.trim() ?? "",
      remplacements: r.details.remplacements?.trim() ?? "",
      lines,
      pending: lines.filter((l) => l.handling === null).length,
    };
  });
}

export async function countPendingDisruptions(db: Db, actor: Actor): Promise<number> {
  if (!hasRole(actor, "vie_scolaire")) return 0;
  const projects = await listDisruptions(db, actor, { from: todayIn(actor.school.timezone) });
  return projects.reduce((n, p) => n + p.pending, 0);
}

/**
 * Enregistre le traitement d'un cours perturbé par la vie scolaire. C'est la
 * seule façon d'indiquer qu'un remplacement est prévu : jamais automatiquement.
 */
export async function handleDisruption(
  db: Db,
  actor: Actor,
  input: { projectId: string; disruptionId: string; status: string; note?: string },
): Promise<void> {
  if (!hasRole(actor, "vie_scolaire")) throw refuse("Seule la vie scolaire peut traiter un cours perturbé.");
  const reset = input.status === "a_traiter";
  if (!reset && !(HANDLING_STATUSES as readonly string[]).includes(input.status)) throw invalide("Traitement inconnu.");
  const row = await db.maybeOne<Row>(`${SQL_PROJECTS} and p.id = $2 for update of p`, [actor.schoolId, input.projectId]);
  if (!row || !coversCycles(hasRole(actor, ...ALL_CYCLES_ROLES) ? [] : actor.cycleIds, row.cycle_ids)) {
    throw introuvable("Action introuvable.");
  }
  const perturbation = (row.details.perturbations ?? []).find((p) => p.id === input.disruptionId);
  if (!perturbation) throw introuvable("Ce cours perturbé ne figure plus dans la fiche.");

  if (reset) {
    await db.query("delete from disruption_handlings where school_id = $1 and project_id = $2 and disruption_id = $3", [
      actor.schoolId,
      input.projectId,
      input.disruptionId,
    ]);
    return;
  }
  const status = input.status as HandlingStatus;
  const note = (input.note ?? "").trim().slice(0, 1000);
  if (status === "remplacement_prevu" && note.length < 3) {
    throw invalide("Précisez le remplacement prévu (qui, quand) : l'équipe du projet en sera informée.");
  }
  const signature = perturbationSignature(perturbation);
  await db.query(
    `insert into disruption_handlings (school_id, project_id, disruption_id, signature, status, note, handled_by, handled_by_name)
     values ($1, $2, $3, $4, $5, nullif($6, ''), $7, $8)
     on conflict (project_id, disruption_id) do update
       set signature = excluded.signature, status = excluded.status, note = excluded.note,
           handled_by = excluded.handled_by, handled_by_name = excluded.handled_by_name, handled_at = now()`,
    [actor.schoolId, input.projectId, input.disruptionId, signature, status, note, actor.memberId, actor.displayName],
  );
  const team = await db.query<{ id: string }>(
    `select organizer_id as id from projects where id = $1
     union select member_id from project_people where project_id = $1 and kind = 'coorganisateur'`,
    [input.projectId],
  );
  const when = perturbation.date ? formatDateLong(perturbation.date) : "date à préciser";
  await notify(db, actor.schoolId, team.map((t) => t.id).filter((id) => id !== actor.memberId), {
    kind: "vie_scolaire",
    projectId: input.projectId,
    title: `Cours perturbé — ${HANDLING_STATUS_LABELS[status].toLowerCase()} : ${row.title}`,
    body: `${actor.displayName} (vie scolaire), pour le cours du ${when}${note ? ` : ${note}` : "."}`,
    href: `/fiches/${input.projectId}`,
    dedupeKey: `perturbation:${input.projectId}:${input.disruptionId}:${status}:${Buffer.from(signature + note).toString("base64url").slice(0, 40)}`,
  });
}

/**
 * Prévient les CPE concernés (par cycle) qu'une action validée perturbe des
 * cours, ou qu'une action annoncée est annulée.
 */
export async function notifyVieScolaire(
  db: Db,
  actor: Actor,
  project: { id: string; title: string; cycleIds: string[]; fiche: FicheData; version: number },
  event: "validation" | "annulation",
): Promise<void> {
  if (!hasDisruptions(project.fiche)) return;
  const members = await db.query<{ id: string; cycle_ids: string[] }>(
    "select id, cycle_ids from memberships where school_id = $1 and status = 'actif' and 'vie_scolaire' = any(roles)",
    [actor.schoolId],
  );
  const recipients = members.filter((m) => coversCycles(m.cycle_ids, project.cycleIds)).map((m) => m.id);
  const count = project.fiche.perturbations.length;
  await notify(db, actor.schoolId, recipients, {
    kind: "vie_scolaire",
    projectId: null,
    title: event === "validation" ? `Cours perturbés à traiter : ${project.title}` : `Action annulée — cours rétablis : ${project.title}`,
    body:
      event === "validation"
        ? `L'action est validée. ${count > 0 ? `${count} cours perturbé${count > 1 ? "s" : ""} à examiner` : "Des cours perturbés sont signalés"} ; aucun remplacement n'est prévu tant que vous ne l'avez pas indiqué.`
        : "L'action validée a été annulée : les cours signalés comme perturbés ont lieu normalement.",
    href: "/vie-scolaire",
    dedupeKey: `vie_scolaire:${project.id}:v${project.version}:${event}`,
  });
}
