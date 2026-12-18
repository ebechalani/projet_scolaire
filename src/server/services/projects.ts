// Fiches action : création, reprise, enregistrement, droits d'accès, listes,
// calendrier et détection des chevauchements.

import { hasRole, type Actor } from "../actor";
import { named, type Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { computeBudget, type BudgetLineInput, type BudgetSummary } from "@/domain/budget";
import { formatPeriod, isIsoDate, normalizeTime, todayIn } from "@/domain/dates";
import { effectiveEndDate, emptyFiche, ficheSchema, type FicheData } from "@/domain/fiche";
import {
  PROJECT_STATUS_LABELS,
  ROLE_LABELS,
  STEP_STATUS_LABELS,
  type ActionType,
  type BudgetStatus,
  type ProjectStatus,
  type Role,
  type StepStatus,
  type VisaRole,
} from "@/domain/referentiel";

// ── Fragments SQL de contrôle d'accès (paramètres nommés, voir actorParams) ───

export function actorParams(actor: Actor) {
  return {
    school: actor.schoolId,
    me: actor.memberId,
    roles: actor.roles,
    // Chef d'établissement et proviseur adjoint lisent tous les dossiers déposés.
    is_chef: hasRole(actor, "chef_etablissement", "proviseur_adjoint"),
    is_finance: hasRole(actor, "finance"),
    is_direction: hasRole(actor, "direction_cycle"),
    is_vie_scolaire: hasRole(actor, "vie_scolaire"),
    all_cycles: actor.cycleIds.length === 0,
    cycle_ids: actor.cycleIds,
  };
}

/** Organisateur ou coorganisateur. */
export const SQL_TEAM = `(
  p.organizer_id = :me
  or exists (select 1 from project_people pp
              where pp.project_id = p.id and pp.member_id = :me and pp.kind = 'coorganisateur')
)`;

const SQL_CYCLE_OK = `(
  :all_cycles
  or not exists (select 1 from project_classes pc where pc.project_id = p.id)
  or exists (select 1 from project_classes pc
               join classes c on c.id = pc.class_id
               join levels l on l.id = c.level_id
              where pc.project_id = p.id and l.cycle_id = any(:cycle_ids::uuid[]))
)`;

/** La personne peut-elle ouvrir le dossier complet ? */
export const SQL_VISIBLE = `(
  ${SQL_TEAM}
  or exists (select 1 from project_people pp where pp.project_id = p.id and pp.member_id = :me)
  or (p.current_version > 0 and (
        :is_chef or :is_finance
        or (:is_direction and ${SQL_CYCLE_OK})
        or (:is_vie_scolaire and ${SQL_CYCLE_OK}
            and exists (select 1 from approval_steps sv
                         where sv.project_id = p.id and sv.member_id is null
                           and sv.role = 'vie_scolaire' and sv.status <> 'a_venir'))
        or exists (select 1 from approval_steps s0
                    where s0.project_id = p.id and s0.member_id = :me and s0.status <> 'a_venir')))
)`;

/** L'étape « s » attend-elle une décision de cette personne ? */
export const SQL_STEP_ELIGIBLE = `(
  not ${SQL_TEAM}
  and (s.member_id = :me
       or (s.member_id is null and s.role = any(:roles::text[])
           and (s.role not in ('direction_cycle', 'vie_scolaire') or ${SQL_CYCLE_OK})))
)`;

// ── Chargement d'une fiche ───────────────────────────────────────────────────

export type ProjectCore = {
  id: string;
  schoolId: string;
  title: string;
  actionType: ActionType | null;
  status: ProjectStatus;
  organizerId: string;
  organizerName: string;
  currentVersion: number;
  revisionReason: string | null;
  financeNotes: string | null;
  firstSubmittedAt: Date | null;
  validatedAt: Date | null;
  closedAt: Date | null;
  closedReason: string | null;
  /** Dossier archivé : consultable, mais en lecture seule. */
  archivedAt: Date | null;
  duplicatedFrom: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type LoadedProject = {
  core: ProjectCore;
  fiche: FicheData;
  cycleIds: string[];
  levelIds: string[];
  classNames: string[];
  budget: BudgetSummary;
};

type ProjectRow = {
  id: string;
  school_id: string;
  school_year_id: string | null;
  organizer_id: string;
  organizer_name: string;
  title: string;
  action_type: ActionType | null;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  room_id: string | null;
  event_id: string | null;
  headcount: number | null;
  budget_status: BudgetStatus;
  details: Partial<FicheData>;
  finance_notes: string | null;
  current_version: number;
  revision_reason: string | null;
  first_submitted_at: Date | null;
  validated_at: Date | null;
  closed_at: Date | null;
  closed_reason: string | null;
  archived_at: Date | null;
  duplicated_from: string | null;
  created_at: Date;
  updated_at: Date;
};

export async function loadProject(
  db: Db,
  actor: Actor,
  projectId: string,
  options: { lock?: boolean } = {},
): Promise<LoadedProject> {
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) throw introuvable("Dossier introuvable.");
  const row = await db.maybeOne<ProjectRow>(
    `select p.*, m.display_name as organizer_name
       from projects p join memberships m on m.id = p.organizer_id
      where p.school_id = $1 and p.id = $2
      ${options.lock ? "for update of p" : ""}`,
    [actor.schoolId, projectId],
  );
  if (!row) throw introuvable("Dossier introuvable.");

  const classes = await db.query<{ class_id: string; name: string; level_id: string; cycle_id: string }>(
    `select pc.class_id, c.name, c.level_id, l.cycle_id
       from project_classes pc
       join classes c on c.id = pc.class_id
       join levels l on l.id = c.level_id
      where pc.project_id = $1
      order by c.sort, c.name`,
    [projectId],
  );
  const people = await db.query<{ member_id: string; kind: "coorganisateur" | "accompagnateur" }>(
    "select member_id, kind from project_people where project_id = $1",
    [projectId],
  );
  const lines = await db.query<{
    label: string;
    amount: string;
    currency: string;
    basis: BudgetLineInput["basis"];
    payer: BudgetLineInput["payer"];
  }>(
    `select label, amount, currency, basis, payer from budget_lines
      where project_id = $1 and section = 'organisateur' order by sort, created_at`,
    [projectId],
  );

  const fiche: FicheData = {
    ...emptyFiche(),
    ...row.details,
    title: row.title,
    actionType: row.action_type,
    schoolYearId: row.school_year_id,
    startDate: row.start_date,
    endDate: row.end_date,
    startTime: normalizeTime(row.start_time),
    endTime: normalizeTime(row.end_time),
    location: row.location ?? "",
    roomId: row.room_id,
    eventId: row.event_id ?? null,
    headcount: row.headcount,
    budgetStatus: row.budget_status,
    classIds: classes.map((c) => c.class_id),
    coorganizerIds: people.filter((p) => p.kind === "coorganisateur").map((p) => p.member_id),
    accompanistIds: people.filter((p) => p.kind === "accompagnateur").map((p) => p.member_id),
    budgetLines: lines.map((l) => ({
      label: l.label,
      amount: Number(l.amount),
      currency: l.currency,
      basis: l.basis,
      payer: l.payer,
    })),
  };

  return {
    core: {
      id: row.id,
      schoolId: row.school_id,
      title: row.title,
      actionType: row.action_type,
      status: row.status,
      organizerId: row.organizer_id,
      organizerName: row.organizer_name,
      currentVersion: row.current_version,
      revisionReason: row.revision_reason,
      financeNotes: row.finance_notes,
      firstSubmittedAt: row.first_submitted_at,
      validatedAt: row.validated_at,
      closedAt: row.closed_at,
      closedReason: row.closed_reason,
      archivedAt: row.archived_at,
      duplicatedFrom: row.duplicated_from,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    fiche,
    cycleIds: [...new Set(classes.map((c) => c.cycle_id))],
    levelIds: [...new Set(classes.map((c) => c.level_id))],
    classNames: classes.map((c) => c.name),
    budget: computeBudget(fiche.budgetStatus === "chiffre" ? fiche.budgetLines : [], fiche.headcount),
  };
}

// ── Droits sur un dossier ────────────────────────────────────────────────────

export type Access = {
  isOrganizer: boolean;
  /** Organisateur ou coorganisateur. */
  isTeam: boolean;
  canView: boolean;
  canEdit: boolean;
  canEditFinance: boolean;
};

export const EDITABLE_STATUSES: ProjectStatus[] = ["brouillon", "a_completer", "en_revision"];

/** Les cycles suivis par la personne recouvrent-ils ceux du projet ? */
export function cycleCovers(actor: Actor, project: LoadedProject): boolean {
  if (actor.cycleIds.length === 0 || project.cycleIds.length === 0) return true;
  return project.cycleIds.some((id) => actor.cycleIds.includes(id));
}

export function directionCovers(actor: Actor, project: LoadedProject): boolean {
  return hasRole(actor, "direction_cycle") && cycleCovers(actor, project);
}

export async function computeAccess(db: Db, actor: Actor, project: LoadedProject): Promise<Access> {
  const { core, fiche } = project;
  const isOrganizer = core.organizerId === actor.memberId;
  const isTeam = isOrganizer || fiche.coorganizerIds.includes(actor.memberId);
  const isAccompanist = fiche.accompanistIds.includes(actor.memberId);
  const deposited = core.currentVersion > 0;

  let canView = isTeam || isAccompanist;
  if (!canView && deposited) {
    canView = hasRole(actor, "chef_etablissement", "proviseur_adjoint", "finance") || directionCovers(actor, project);
    if (!canView && hasRole(actor, "vie_scolaire") && cycleCovers(actor, project)) {
      // La vie scolaire n'ouvre un dossier que si une étape de son circuit lui est adressée.
      const asked = await db.maybeOne(
        "select 1 from approval_steps where project_id = $1 and member_id is null and role = 'vie_scolaire' and status <> 'a_venir' limit 1",
        [core.id],
      );
      canView = asked !== null;
    }
    if (!canView) {
      const named = await db.maybeOne(
        "select 1 from approval_steps where project_id = $1 and member_id = $2 and status <> 'a_venir' limit 1",
        [core.id, actor.memberId],
      );
      canView = named !== null;
    }
  }
  return {
    isOrganizer,
    isTeam,
    canView,
    canEdit: isTeam && EDITABLE_STATUSES.includes(core.status) && core.archivedAt === null,
    // Section réservée : jamais pour un membre de l'équipe du projet.
    canEditFinance: hasRole(actor, "finance") && !isTeam && deposited && canView && core.archivedAt === null,
  };
}

export const ARCHIVED_MESSAGE = "Ce dossier est archivé : il est consultable, mais plus modifiable.";

/**
 * Charge un dossier ou répond « introuvable » si la personne n'y a pas droit.
 * `lock` annonce une écriture : elle est refusée sur un dossier archivé.
 */
export async function loadVisibleProject(
  db: Db,
  actor: Actor,
  projectId: string,
  options: { lock?: boolean } = {},
): Promise<{ project: LoadedProject; access: Access }> {
  const project = await loadProject(db, actor, projectId, options);
  const access = await computeAccess(db, actor, project);
  // Même réponse que pour un dossier inexistant : on ne révèle pas son existence.
  if (!access.canView) throw introuvable("Dossier introuvable.");
  if (options.lock && project.core.archivedAt !== null) throw refuse(ARCHIVED_MESSAGE);
  return { project, access };
}

// ── Création et enregistrement ───────────────────────────────────────────────

export async function logEvent(
  db: Db,
  actor: Actor,
  projectId: string,
  event: { kind: string; message?: string | null; versionNo?: number | null; role?: Role | null; data?: unknown },
): Promise<void> {
  await db.query(
    `insert into project_events (school_id, project_id, version_no, actor_id, actor_name, actor_role, kind, message, data)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actor.schoolId,
      projectId,
      event.versionNo ?? null,
      actor.memberId,
      actor.displayName,
      event.role ? ROLE_LABELS[event.role] : null,
      event.kind,
      event.message ?? null,
      JSON.stringify(event.data ?? {}),
    ],
  );
}

export async function createDraft(
  db: Db,
  actor: Actor,
  input: { title: string; startDate?: string | null; eventId?: string | null },
): Promise<string> {
  if (!hasRole(actor, "enseignant")) {
    throw refuse("Seuls les enseignants peuvent créer une fiche action.");
  }
  const title = input.title.trim().slice(0, 200);
  if (title.length < 2) throw invalide("Donnez un intitulé à votre action pour commencer.");
  const startDate = input.startDate && isIsoDate(input.startDate) ? input.startDate : null;
  const year = await db.maybeOne<{ id: string }>(
    `select id from school_years where school_id = $1
      order by (case when $2::date between start_date and end_date then 0 else 1 end), is_current desc
      limit 1`,
    [actor.schoolId, startDate],
  );
  // L'événement doit appartenir à l'établissement actif et être encore proposé.
  const event = input.eventId
    ? await db.maybeOne<{ id: string }>(
        "select id from ref_items where school_id = $1 and id::text = $2 and kind = 'evenement' and active",
        [actor.schoolId, input.eventId],
      )
    : null;
  if (input.eventId && !event) throw invalide("Cet événement n'est pas proposé dans votre établissement.");
  // La date de préparation est celle du jour où la fiche est commencée.
  const details = { preparation: todayIn(actor.school.timezone) };
  const row = await db.one<{ id: string }>(
    `insert into projects (school_id, school_year_id, organizer_id, title, start_date, updated_by, event_id, details)
     values ($1, $2, $3, $4, $5, $3, $6, $7) returning id`,
    [actor.schoolId, year?.id ?? null, actor.memberId, title, startDate, event?.id ?? null, JSON.stringify(details)],
  );
  if (startDate) await refreshSlot(db, actor, row.id);
  await logEvent(db, actor, row.id, { kind: "creation", message: "Brouillon créé." });
  return row.id;
}

/** Recalcule le créneau absolu dans le fuseau de l'établissement. */
async function refreshSlot(db: Db, actor: Actor, projectId: string): Promise<void> {
  await db.query(
    `update projects p
        set starts_at = case when p.start_date is null then null
                             else ((p.start_date + coalesce(p.start_time, time '00:00'))::timestamp at time zone $3) end,
            ends_at = case when p.start_date is null then null
                           when p.end_time is not null
                           then ((coalesce(p.end_date, p.start_date) + p.end_time)::timestamp at time zone $3)
                           else ((coalesce(p.end_date, p.start_date) + 1)::timestamp at time zone $3) end
      where p.school_id = $1 and p.id = $2`,
    [actor.schoolId, projectId, actor.school.timezone],
  );
}

async function existingIds(db: Db, sql: string, params: unknown[]): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(sql, params);
  return new Set(rows.map((r) => r.id));
}

/** Champs conservés dans la colonne JSON « details ». */
const COLUMN_FIELDS: (keyof FicheData)[] = [
  "title", "actionType", "schoolYearId", "startDate", "endDate", "startTime", "endTime",
  "location", "roomId", "headcount", "budgetStatus", "classIds", "coorganizerIds",
  "accompanistIds", "budgetLines", "eventId",
];

export type SaveResult = { updatedAt: string };

/**
 * Enregistre la fiche (brouillon incomplet accepté). Les références inconnues
 * dans l'établissement sont écartées : impossible de pointer vers une autre école.
 */
export async function saveFiche(db: Db, actor: Actor, projectId: string, input: unknown): Promise<SaveResult> {
  const parsed = ficheSchema.safeParse(input);
  if (!parsed.success) {
    throw invalide("Certaines valeurs saisies sont invalides.", parsed.error.issues.map((i) => i.path.join(".")));
  }
  const f = parsed.data as FicheData;

  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.canEdit) {
    throw refuse(
      access.isTeam
        ? "Cette fiche n'est plus modifiable dans son état actuel."
        : "Seule l'équipe du projet peut modifier la fiche.",
    );
  }
  const s = actor.schoolId;

  if (f.schoolYearId) {
    const ok = await db.maybeOne("select 1 from school_years where school_id = $1 and id = $2", [s, f.schoolYearId]);
    if (!ok) f.schoolYearId = null;
  }
  if (f.roomId) {
    const ok = await db.maybeOne(
      "select 1 from ref_items where school_id = $1 and id = $2 and kind = 'salle'",
      [s, f.roomId],
    );
    if (!ok) f.roomId = null;
  }
  const classIds = await existingIds(db, "select id from classes where school_id = $1 and id = any($2)", [s, f.classIds]);
  f.classIds = f.classIds.filter((id) => classIds.has(id));

  const refIds = async (ids: string[], kind: string) => {
    const found = await existingIds(
      db,
      "select id from ref_items where school_id = $1 and kind = $3 and id = any($2)",
      [s, ids, kind],
    );
    return ids.filter((id) => found.has(id));
  };
  f.disciplineIds = await refIds(f.disciplineIds, "discipline");
  f.axisIds = await refIds(f.axisIds, "axe");
  f.peObjectiveIds = await refIds(f.peObjectiveIds, "objectif_pe");
  f.pathIds = await refIds(f.pathIds, "parcours");
  f.competenceIds = await refIds(f.competenceIds, "competence");
  f.eventId = f.eventId ? ((await refIds([f.eventId], "evenement"))[0] ?? null) : null;
  f.communicationNeeds = [...new Set(f.communicationNeeds)];
  f.datePendingNote = f.datePendingNote.trim();

  const members = await existingIds(
    db,
    "select id from memberships where school_id = $1 and status <> 'desactive' and id = any($2)",
    [s, [...f.coorganizerIds, ...f.accompanistIds, ...f.perturbations.flatMap((p) => (p.teacherId ? [p.teacherId] : []))]],
  );
  // Cours perturbés : classes et enseignants de l'établissement uniquement.
  const perturbationClasses = await existingIds(db, "select id from classes where school_id = $1 and id = any($2)", [
    s,
    f.perturbations.flatMap((p) => (p.classId ? [p.classId] : [])),
  ]);
  const seenPerturbations = new Set<string>();
  f.perturbations = f.perturbations
    .filter((p) => (seenPerturbations.has(p.id) ? false : (seenPerturbations.add(p.id), true)))
    .map((p) => ({
      ...p,
      classId: p.classId && perturbationClasses.has(p.classId) ? p.classId : null,
      teacherId: p.teacherId && members.has(p.teacherId) ? p.teacherId : null,
      teacherName: p.teacherName.trim(),
      subject: p.subject.trim(),
      note: p.note.trim(),
    }));
  const organizerId = project.core.organizerId;
  f.coorganizerIds = [...new Set(f.coorganizerIds)].filter((id) => members.has(id) && id !== organizerId);
  f.accompanistIds = [...new Set(f.accompanistIds)].filter((id) => members.has(id));

  const currencies = new Set(
    (await db.query<{ code: string }>("select code from currencies where school_id = $1", [s])).map((c) => c.code),
  );
  f.budgetLines = f.budgetLines.map((l) => ({ ...l, currency: currencies.has(l.currency) ? l.currency : "" }));

  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(f)) {
    if (!COLUMN_FIELDS.includes(key as keyof FicheData)) details[key] = value;
  }
  const endDate = effectiveEndDate(f);

  const updated = await db.one<{ updated_at: Date }>(
    `update projects
        set title = $3, action_type = $4, school_year_id = $5,
            start_date = $6, end_date = $7, start_time = $8, end_time = $9,
            location = nullif($10, ''), room_id = $11, headcount = $12, budget_status = $13,
            details = $14, updated_at = now(), updated_by = $15, event_id = $16
      where school_id = $1 and id = $2
      returning updated_at`,
    [
      s, projectId, f.title.trim(), f.actionType, f.schoolYearId,
      f.startDate, endDate, f.startTime, f.endTime,
      f.location.trim(), f.roomId, f.headcount, f.budgetStatus,
      JSON.stringify(details), actor.memberId, f.eventId,
    ],
  );
  await refreshSlot(db, actor, projectId);

  await db.query("delete from project_classes where project_id = $1", [projectId]);
  for (const classId of f.classIds) {
    await db.query("insert into project_classes (school_id, project_id, class_id) values ($1, $2, $3)", [
      s, projectId, classId,
    ]);
  }
  await db.query("delete from project_people where project_id = $1", [projectId]);
  for (const id of f.coorganizerIds) {
    await db.query(
      "insert into project_people (school_id, project_id, member_id, kind) values ($1, $2, $3, 'coorganisateur')",
      [s, projectId, id],
    );
  }
  for (const id of f.accompanistIds) {
    await db.query(
      "insert into project_people (school_id, project_id, member_id, kind) values ($1, $2, $3, 'accompagnateur')",
      [s, projectId, id],
    );
  }
  // Seules les lignes de l'organisateur sont touchées : la section réservée
  // au service financier n'est jamais modifiée ici.
  await db.query("delete from budget_lines where project_id = $1 and section = 'organisateur'", [projectId]);
  let sort = 0;
  for (const line of f.budgetLines) {
    // Une ligne incomplète est conservée dans le brouillon dès qu'elle a une devise valide.
    if (!line.currency) continue;
    await db.query(
      `insert into budget_lines (school_id, project_id, section, label, amount, currency, basis, payer, sort)
       values ($1, $2, 'organisateur', $3, $4, $5, $6, $7, $8)`,
      [s, projectId, line.label.trim(), line.amount ?? 0, line.currency, line.basis, line.payer, sort++],
    );
  }
  return { updatedAt: updated.updated_at.toISOString() };
}

/** Supprime un brouillon jamais déposé (organisateur uniquement). */
export async function deleteDraft(db: Db, actor: Actor, projectId: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isOrganizer || project.core.status !== "brouillon" || project.core.currentVersion > 0) {
    throw refuse("Seul un brouillon jamais déposé peut être supprimé par son organisateur.");
  }
  await db.query("delete from projects where school_id = $1 and id = $2", [actor.schoolId, projectId]);
}

/**
 * Duplique un projet en un nouveau brouillon dont la personne devient
 * l'organisatrice. Ne sont PAS repris : les visas et l'historique, les dates
 * et horaires, les cours perturbés, les tâches terminées, les pièces, les
 * documents, le bilan, la section du service financier et les médias.
 */
export async function duplicateProject(db: Db, actor: Actor, projectId: string): Promise<string> {
  if (!hasRole(actor, "enseignant")) throw refuse("Seuls les enseignants peuvent dupliquer une fiche action.");
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  const source = project.fiche;
  const year = await db.maybeOne<{ id: string }>(
    "select id from school_years where school_id = $1 order by is_current desc, start_date desc limit 1",
    [actor.schoolId],
  );
  const title = `${source.title.trim().slice(0, 190)} (copie)`;
  const row = await db.one<{ id: string }>(
    `insert into projects (school_id, school_year_id, organizer_id, title, updated_by, duplicated_from)
     values ($1, $2, $3, $4, $3, $5) returning id`,
    [actor.schoolId, year?.id ?? null, actor.memberId, title, projectId],
  );
  const copy: FicheData = {
    ...source,
    title,
    schoolYearId: year?.id ?? null,
    // Les dates ne sont jamais reprises : elles sont à saisir pour la nouvelle action.
    preparation: "",
    startDate: null,
    endDate: null,
    startTime: null,
    endTime: null,
    datePending: false,
    datePendingNote: "",
    reunionDate: null,
    perturbations: [],
    coursPerturbes: "",
    remplacements: "",
    formation: "aucune",
    formationDetail: "",
    coorganizerIds: source.coorganizerIds.filter((id) => id !== actor.memberId),
    // Les notes internes appartiennent à l'équipe du projet d'origine.
    notesInternes: access.isTeam ? source.notesInternes : "",
  };
  await saveFiche(db, actor, row.id, copy);
  const tasks = await db.query<{ title: string; description: string | null; suggested_role: string | null; sort: number }>(
    `select title, description, suggested_role, sort from tasks
      where school_id = $1 and project_id = $2 and status <> 'terminee' order by sort, created_at`,
    [actor.schoolId, projectId],
  );
  for (const task of tasks) {
    // Sans responsable ni échéance : personne n'est sollicité avant relecture.
    await db.query(
      `insert into tasks (school_id, project_id, title, description, suggested_role, origin, created_by, sort)
       values ($1, $2, $3, $4, $5, 'copie', $6, $7)`,
      [actor.schoolId, row.id, task.title, task.description, task.suggested_role, actor.memberId, task.sort],
    );
  }
  await logEvent(db, actor, row.id, {
    kind: "creation",
    message: `Brouillon créé par duplication de « ${source.title || "(sans titre)"} ». Les visas, les dates, les tâches terminées, les pièces, les documents, le bilan et les médias n'ont pas été repris.`,
    data: { source: projectId, taches: tasks.length },
  });
  return row.id;
}

// ── Chevauchements ───────────────────────────────────────────────────────────

export type Conflict = {
  /** Créneau de l'autre action, en clair. */
  slot: string;
  resources: { kind: "classe" | "personne" | "salle"; label: string }[];
  /** Intitulé de l'autre action, uniquement si elle figure au calendrier partagé. */
  title: string | null;
  projectId: string | null;
};

/**
 * Cherche les actions du même établissement dont le créneau chevauche celui de
 * la fiche pour une même classe, une même personne ou une même salle.
 * Deux créneaux qui se touchent sans se recouvrir ne sont pas signalés.
 * Pour un projet non partagé, seuls le créneau et la ressource sont indiqués.
 */
export async function findConflicts(db: Db, actor: Actor, projectId: string): Promise<Conflict[]> {
  const [sql, params] = named(
    `with me as (
       select p.id, p.starts_at, p.ends_at, p.room_id, p.organizer_id
         from projects p where p.school_id = :school and p.id = :project
     ),
     my_people as (
       select organizer_id as member_id from me
       union select pp.member_id from project_people pp where pp.project_id = :project
     )
     select p.id, p.title, p.current_version, p.start_date, p.end_date, p.start_time, p.end_time,
            ${SQL_VISIBLE} as visible,
            (select coalesce(array_agg(c.name order by c.name), '{}')
               from project_classes pc join classes c on c.id = pc.class_id
              where pc.project_id = p.id
                and pc.class_id in (select class_id from project_classes where project_id = :project)) as classes,
            (select coalesce(array_agg(distinct m.display_name), '{}')
               from memberships m
              where m.id in (select member_id from my_people)
                and (m.id = p.organizer_id
                     or exists (select 1 from project_people pp where pp.project_id = p.id and pp.member_id = m.id))) as people,
            (select r.label from ref_items r
              where r.id = p.room_id and p.room_id = (select room_id from me)) as room
       from projects p, me
      where p.school_id = :school
        and p.id <> me.id
        and p.status not in ('annulee', 'refusee')
        and me.starts_at is not null and p.starts_at is not null
        and p.starts_at < me.ends_at and p.ends_at > me.starts_at
      order by p.starts_at`,
    { ...actorParams(actor), project: projectId },
  );
  const rows = await db.query<{
    id: string;
    title: string;
    current_version: number;
    start_date: string;
    end_date: string | null;
    start_time: string | null;
    end_time: string | null;
    visible: boolean;
    classes: string[];
    people: string[];
    room: string | null;
  }>(sql, params);

  const conflicts: Conflict[] = [];
  for (const row of rows) {
    const resources: Conflict["resources"] = [
      ...row.classes.map((label) => ({ kind: "classe" as const, label })),
      ...row.people.map((label) => ({ kind: "personne" as const, label })),
      ...(row.room ? [{ kind: "salle" as const, label: row.room }] : []),
    ];
    if (resources.length === 0) continue;
    const shared = row.current_version > 0;
    conflicts.push({
      slot: formatPeriod(row.start_date, row.end_date, normalizeTime(row.start_time), normalizeTime(row.end_time)),
      resources,
      title: shared || row.visible ? row.title : null,
      projectId: row.visible ? row.id : null,
    });
  }
  return conflicts;
}

// ── Listes et compteurs ──────────────────────────────────────────────────────

export type ListView = "mes-fiches" | "a-valider" | "en-cours" | "a-completer" | "validees" | "toutes";

export const LIST_VIEW_LABELS: Record<ListView, string> = {
  "mes-fiches": "Mes fiches",
  "a-valider": "À valider · non ouvertes",
  "en-cours": "En cours de traitement",
  "a-completer": "À compléter",
  validees: "Validées",
  toutes: "Toutes les fiches accessibles",
};

const SQL_CURRENT_STEP = `
  left join lateral (
    select s.* from approval_steps s
     where s.project_id = p.id and s.version_no = p.current_version
       and s.status in ('recue', 'en_examen')
     order by s.position limit 1
  ) s on true`;

function viewCondition(view: ListView): string {
  switch (view) {
    case "mes-fiches":
      return SQL_TEAM;
    case "a-valider":
      return `p.status = 'deposee' and s.status = 'recue' and ${SQL_STEP_ELIGIBLE}`;
    case "en-cours":
      return `p.status = 'deposee' and (${SQL_TEAM} or (s.status = 'en_examen' and ${SQL_STEP_ELIGIBLE}))`;
    case "a-completer":
      return `p.status in ('a_completer', 'en_revision') and ${SQL_TEAM}`;
    case "validees":
      return `p.status in ('validee', 'realisee') and ${SQL_VISIBLE}`;
    case "toutes":
      return SQL_VISIBLE;
  }
}

export type ProjectListItem = {
  id: string;
  title: string;
  actionType: ActionType | null;
  status: ProjectStatus;
  statusLabel: string;
  organizerName: string;
  period: string;
  startDate: string | null;
  classNames: string[];
  nextAction: string;
  responsible: string;
  updatedAt: Date;
};

export type StepSummary = {
  label: string;
  status: StepStatus;
  role: VisaRole | null;
  memberName: string | null;
};

/** Statut lisible : distingue « reçue, non ouverte » de « en cours d'examen ». */
export function displayStatus(status: ProjectStatus, step: StepSummary | null): string {
  if (status === "deposee" && step) return STEP_STATUS_LABELS[step.status];
  return PROJECT_STATUS_LABELS[status];
}

export function nextAction(
  status: ProjectStatus,
  organizerName: string,
  step: StepSummary | null,
  datePending = false,
): { action: string; responsible: string } {
  switch (status) {
    case "brouillon":
      return { action: "Compléter la fiche puis la déposer", responsible: organizerName };
    case "deposee":
      if (!step) return { action: "Examen en cours", responsible: "—" };
      return {
        action: step.label,
        responsible: step.memberName ?? (step.role ? ROLE_LABELS[step.role] : "—"),
      };
    case "a_completer":
      return { action: "Corriger la fiche puis la redéposer", responsible: organizerName };
    case "en_revision":
      return { action: "Terminer la révision puis redéposer la fiche", responsible: organizerName };
    case "validee":
      // Validation de principe : la date reste à arrêter avant toute réalisation.
      if (datePending) return { action: "Fixer la date, puis ouvrir une révision de la fiche pour la saisir", responsible: organizerName };
      return { action: "Réaliser l'action, puis confirmer sa réalisation", responsible: organizerName };
    case "realisee":
      return { action: "Aucune action attendue", responsible: "—" };
    case "refusee":
    case "annulee":
      return { action: "Dossier clos", responsible: "—" };
  }
}

type ListRow = {
  id: string;
  title: string;
  action_type: ActionType | null;
  status: ProjectStatus;
  organizer_name: string;
  start_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  updated_at: Date;
  class_names: string[];
  step_label: string | null;
  step_status: StepStatus | null;
  step_role: VisaRole | null;
  step_member_name: string | null;
  date_pending: boolean;
};

export async function listProjects(
  db: Db,
  actor: Actor,
  view: ListView,
  filters: { search?: string } = {},
): Promise<ProjectListItem[]> {
  const search = filters.search?.trim() ?? "";
  const [sql, params] = named(
    `select p.id, p.title, p.action_type, p.status, o.display_name as organizer_name,
            p.start_date, p.end_date, p.start_time, p.end_time, p.updated_at,
            coalesce(p.details->>'datePending', 'false') = 'true' as date_pending,
            (select coalesce(array_agg(c.name order by c.sort, c.name), '{}')
               from project_classes pc join classes c on c.id = pc.class_id
              where pc.project_id = p.id) as class_names,
            s.label as step_label, s.status as step_status, s.role as step_role,
            (select sm.display_name from memberships sm where sm.id = s.member_id) as step_member_name
       from projects p
       join memberships o on o.id = p.organizer_id
       ${SQL_CURRENT_STEP}
      where p.school_id = :school
        and p.archived_at is null
        and (${viewCondition(view)})
        and (:search = '' or p.title ilike '%' || :search || '%')
      order by p.updated_at desc
      limit 200`,
    { ...actorParams(actor), search },
  );
  const rows = await db.query<ListRow>(sql, params);
  return rows.map((r) => {
    const step: StepSummary | null = r.step_status
      ? { label: r.step_label!, status: r.step_status, role: r.step_role, memberName: r.step_member_name }
      : null;
    const next = nextAction(r.status, r.organizer_name, step, r.date_pending);
    return {
      id: r.id,
      title: r.title,
      actionType: r.action_type,
      status: r.status,
      statusLabel: displayStatus(r.status, step),
      organizerName: r.organizer_name,
      period: formatPeriod(r.start_date, r.end_date, normalizeTime(r.start_time), normalizeTime(r.end_time)),
      startDate: r.start_date,
      classNames: r.class_names,
      nextAction: next.action,
      responsible: next.responsible,
      updatedAt: r.updated_at,
    };
  });
}

export async function countViews(db: Db, actor: Actor): Promise<Record<Exclude<ListView, "toutes">, number>> {
  const views: Exclude<ListView, "toutes">[] = ["mes-fiches", "a-valider", "en-cours", "a-completer", "validees"];
  const [sql, params] = named(
    `select ${views.map((v, i) => `count(*) filter (where ${viewCondition(v)}) as c${i}`).join(", ")}
       from projects p ${SQL_CURRENT_STEP}
      where p.school_id = :school and p.archived_at is null`,
    actorParams(actor),
  );
  const row = await db.one<Record<string, string>>(sql, params);
  return Object.fromEntries(views.map((v, i) => [v, Number(row[`c${i}`])])) as Record<
    Exclude<ListView, "toutes">,
    number
  >;
}

// ── Calendrier partagé ───────────────────────────────────────────────────────

export type CalendarKind = "brouillon" | "previsionnel" | "confirme";

export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  brouillon: "Brouillon (visible par l'équipe)",
  previsionnel: "Prévisionnel",
  confirme: "Confirmé",
};

export type CalendarEvent = {
  id: string;
  title: string;
  actionType: ActionType | null;
  kind: CalendarKind;
  statusLabel: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  classNames: string[];
  location: string | null;
  organizerName: string;
  /** Événement de l'établissement auquel l'action est rattachée. */
  eventLabel: string | null;
  /** La personne peut-elle ouvrir le dossier complet ? */
  canOpen: boolean;
};

export type CalendarFilters = {
  eventId?: string;
  levelId?: string;
  classId?: string;
  actionType?: string;
  kind?: string;
};

type CalendarRow = {
  id: string;
  title: string;
  action_type: ActionType | null;
  status: ProjectStatus;
  current_version: number;
  start_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  room: string | null;
  organizer_name: string;
  can_open: boolean;
  class_names: string[];
  event_id: string | null;
  event_label: string | null;
  pending_note: string | null;
};

/**
 * Lecture « calendrier » : informations limitées (intitulé, type, créneau,
 * classes, lieu), sans le contenu du dossier. Un brouillon n'apparaît que pour
 * son équipe ; les fiches annulées ou refusées n'apparaissent pas.
 */
async function calendarRows(db: Db, actor: Actor, condition: string, values: Record<string, unknown>): Promise<CalendarRow[]> {
  const [sql, params] = named(
    `select p.id, p.title, p.action_type, p.status, p.current_version, p.start_date,
            coalesce(p.end_date, p.start_date) as end_date, p.start_time, p.end_time, p.location,
            (select r.label from ref_items r where r.id = p.room_id) as room,
            o.display_name as organizer_name,
            ${SQL_VISIBLE} as can_open,
            (select coalesce(array_agg(c.name order by c.sort, c.name), '{}')
               from project_classes pc join classes c on c.id = pc.class_id
              where pc.project_id = p.id) as class_names,
            p.event_id,
            (select r.label from ref_items r where r.id = p.event_id) as event_label,
            p.details->>'datePendingNote' as pending_note
       from projects p
       join memberships o on o.id = p.organizer_id
      where p.school_id = :school
        and p.status not in ('annulee', 'refusee')
        and (p.current_version > 0 or ${SQL_TEAM}
             or exists (select 1 from project_people pp where pp.project_id = p.id and pp.member_id = :me))
        and ${condition}
      order by p.start_date nulls last, p.start_time nulls first, p.title`,
    { ...actorParams(actor), ...values },
  );
  return db.query<CalendarRow>(sql, params);
}

function calendarKind(r: Pick<CalendarRow, "status" | "current_version">): CalendarKind {
  return r.status === "validee" || r.status === "realisee" ? "confirme" : r.current_version > 0 ? "previsionnel" : "brouillon";
}

function calendarStatusLabel(r: Pick<CalendarRow, "status" | "current_version">): string {
  const kind = calendarKind(r);
  return kind === "brouillon" ? "Brouillon" : kind === "confirme" ? PROJECT_STATUS_LABELS[r.status] : "Prévisionnel — en attente de validation";
}

/**
 * Événements du calendrier entre deux dates. Informations limitées : intitulé,
 * type, créneau, classes, lieu. Un brouillon daté n'apparaît que pour son équipe.
 */
export async function listCalendar(
  db: Db,
  actor: Actor,
  from: string,
  to: string,
  filters: CalendarFilters = {},
): Promise<CalendarEvent[]> {
  const rows = await calendarRows(
    db,
    actor,
    `p.start_date is not null
        and p.start_date <= :to::date and coalesce(p.end_date, p.start_date) >= :from::date
        and (:action_type = '' or p.action_type = :action_type)
        and (:event_id = '' or p.event_id::text = :event_id)
        and (:class_id = '' or exists (
              select 1 from project_classes pc where pc.project_id = p.id and pc.class_id::text = :class_id))
        and (:level_id = '' or exists (
              select 1 from project_classes pc join classes c on c.id = pc.class_id
               where pc.project_id = p.id and c.level_id::text = :level_id))`,
    {
      from,
      to,
      action_type: filters.actionType ?? "",
      event_id: filters.eventId ?? "",
      class_id: filters.classId ?? "",
      level_id: filters.levelId ?? "",
    },
  );
  const events = rows.map(
    (r): CalendarEvent => ({
      id: r.id,
      title: r.title || "(sans titre)",
      actionType: r.action_type,
      kind: calendarKind(r),
      statusLabel: calendarStatusLabel(r),
      startDate: r.start_date as string,
      endDate: r.end_date as string,
      startTime: normalizeTime(r.start_time),
      endTime: normalizeTime(r.end_time),
      classNames: r.class_names,
      location: [r.room, r.location].filter(Boolean).join(" — ") || null,
      organizerName: r.organizer_name,
      eventLabel: r.event_label,
      canOpen: r.can_open,
    }),
  );
  return filters.kind ? events.filter((e) => e.kind === filters.kind) : events;
}

/** Action rattachée à un événement : mêmes informations que le calendrier, date éventuellement à confirmer. */
export type EventAction = Omit<CalendarEvent, "startDate" | "endDate" | "eventLabel"> & {
  eventId: string;
  startDate: string | null;
  endDate: string | null;
  /** Période envisagée quand la date n'est pas encore fixée. */
  pendingNote: string;
};

/**
 * Actions d'un événement de l'établissement, dans l'ordre chronologique ;
 * celles dont la date reste à confirmer viennent à la fin. Mêmes règles de
 * visibilité que le calendrier.
 */
export async function listEventActions(db: Db, actor: Actor, eventId?: string): Promise<EventAction[]> {
  const rows = await calendarRows(db, actor, "p.event_id is not null and (:event_id = '' or p.event_id::text = :event_id)", { event_id: eventId ?? "" });
  return rows.map(
    (r): EventAction => ({
      eventId: r.event_id as string,
      id: r.id,
      title: r.title || "(sans titre)",
      actionType: r.action_type,
      kind: calendarKind(r),
      statusLabel: calendarStatusLabel(r),
      startDate: r.start_date,
      endDate: r.end_date,
      startTime: normalizeTime(r.start_time),
      endTime: normalizeTime(r.end_time),
      classNames: r.class_names,
      location: [r.room, r.location].filter(Boolean).join(" — ") || null,
      organizerName: r.organizer_name,
      canOpen: r.can_open,
      pendingNote: (r.pending_note ?? "").trim(),
    }),
  );
}
