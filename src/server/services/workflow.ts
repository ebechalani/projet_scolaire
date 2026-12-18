// Circuit de validation en action : dépôt, ouverture, décisions, relances,
// réalisation, annulation, révision et section réservée au service financier.

import { hasRole, type Actor } from "../actor";
import type { Db } from "../db";
import { AppError, conflit, introuvable, invalide, refuse } from "../errors";
import { loadRules } from "./workflow-config";
import { notify } from "./notifications";
import { findPeriodAlerts, type PeriodAlert } from "./periods";
import { notifyVieScolaire } from "./vie-scolaire";
import {
  cycleCovers,
  findConflicts,
  loadVisibleProject,
  logEvent,
  type Access,
  type Conflict,
  type LoadedProject,
} from "./projects";
import { computeFinance, type FinanceLineInput, type FinanceTotals } from "@/domain/budget";
import { selectCircuit, type CircuitSelection, type RuleStep } from "@/domain/circuit";
import { checkCompleteness, circuitFingerprint, completenessWarnings, effectiveEndDate, type Missing } from "@/domain/fiche";
import { CYCLE_SCOPED_ROLES, ROLE_LABELS, type Role, type StepStatus, type VisaRole } from "@/domain/referentiel";

// ── Étapes ───────────────────────────────────────────────────────────────────

export type Step = {
  id: string;
  versionNo: number;
  position: number;
  label: string;
  role: VisaRole | null;
  memberId: string | null;
  memberName: string | null;
  status: StepStatus;
  carried: boolean;
  activatedAt: Date | null;
  openedAt: Date | null;
  openedByName: string | null;
  decidedAt: Date | null;
  decidedById: string | null;
  decidedByName: string | null;
  decidedRole: string | null;
  comment: string | null;
  lastReminderAt: Date | null;
  reminderCount: number;
};

type StepRow = {
  id: string;
  version_no: number;
  position: number;
  label: string;
  role: VisaRole | null;
  member_id: string | null;
  member_name: string | null;
  status: StepStatus;
  carried_from: string | null;
  activated_at: Date | null;
  opened_at: Date | null;
  opened_by_name: string | null;
  decided_at: Date | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_role: string | null;
  comment: string | null;
  last_reminder_at: Date | null;
  reminder_count: number;
};

const mapStep = (r: StepRow): Step => ({
  id: r.id,
  versionNo: r.version_no,
  position: r.position,
  label: r.label,
  role: r.role,
  memberId: r.member_id,
  memberName: r.member_name,
  status: r.status,
  carried: r.carried_from !== null,
  activatedAt: r.activated_at,
  openedAt: r.opened_at,
  openedByName: r.opened_by_name,
  decidedAt: r.decided_at,
  decidedById: r.decided_by,
  decidedByName: r.decided_by_name,
  decidedRole: r.decided_role,
  comment: r.comment,
  lastReminderAt: r.last_reminder_at,
  reminderCount: r.reminder_count,
});

export async function loadSteps(db: Db, projectId: string, versionNo?: number): Promise<Step[]> {
  const rows = await db.query<StepRow>(
    `select s.id, s.version_no, s.position, s.label, s.role, s.member_id, s.status, s.carried_from,
            s.activated_at, s.opened_at, s.decided_at, s.decided_by, s.decided_role, s.comment,
            s.last_reminder_at, s.reminder_count,
            (select m.display_name from memberships m where m.id = s.member_id) as member_name,
            (select m.display_name from memberships m where m.id = s.opened_by) as opened_by_name,
            (select m.display_name from memberships m where m.id = s.decided_by) as decided_by_name
       from approval_steps s
      where s.project_id = $1 and ($2::int is null or s.version_no = $2)
      order by s.version_no, s.position`,
    [projectId, versionNo ?? null],
  );
  return rows.map(mapStep);
}

/** Étape en attente de décision pour la version courante. */
export function currentStep(steps: Step[], versionNo: number): Step | null {
  return (
    steps.find((s) => s.versionNo === versionNo && (s.status === "recue" || s.status === "en_examen")) ?? null
  );
}

/**
 * La personne peut-elle décider de cette étape ? Jamais pour un membre de
 * l'équipe du projet, quels que soient ses autres rôles.
 */
export function stepEligibility(
  actor: Actor,
  step: Step,
  project: LoadedProject,
  access: Access,
): { eligible: boolean; reason: string | null } {
  const matches = step.memberId
    ? step.memberId === actor.memberId
    : step.role !== null &&
      hasRole(actor, step.role) &&
      (!CYCLE_SCOPED_ROLES.includes(step.role) || cycleCovers(actor, project));
  if (!matches) return { eligible: false, reason: null };
  if (access.isTeam) {
    return {
      eligible: false,
      reason:
        "Vous faites partie de l'équipe de ce projet : vous ne pouvez pas valider votre propre demande. Une autre personne habilitée doit intervenir.",
    };
  }
  return { eligible: true, reason: null };
}

/** Personnes habilitées à traiter une étape (équipe du projet exclue). */
async function eligibleMembers(
  db: Db,
  actor: Actor,
  project: LoadedProject,
  step: { role: VisaRole | null; memberId: string | null },
): Promise<{ id: string; name: string }[]> {
  const team = [project.core.organizerId, ...project.fiche.coorganizerIds];
  const rows = await db.query<{ id: string; display_name: string }>(
    `select m.id, m.display_name
       from memberships m
      where m.school_id = $1 and m.status <> 'desactive'
        and m.id <> all($2::uuid[])
        and (
          ($3::uuid is not null and m.id = $3)
          or ($3::uuid is null and $4::text = any(m.roles)
              and ($4::text not in ('direction_cycle', 'vie_scolaire') or m.cycle_ids = '{}'
                   or cardinality($5::uuid[]) = 0 or m.cycle_ids && $5::uuid[]))
        )
      order by m.display_name`,
    [actor.schoolId, team, step.memberId, step.role, project.cycleIds],
  );
  return rows.map((r) => ({ id: r.id, name: r.display_name }));
}

const dossierHref = (projectId: string, tab = "") => `/fiches/${projectId}${tab ? `/${tab}` : ""}`;

// ── Dépôt ────────────────────────────────────────────────────────────────────

export type VersionInfo = {
  versionNo: number;
  submittedAt: Date;
  submittedByName: string;
  circuit: CircuitSelection;
};

type Snapshot = {
  fiche: LoadedProject["fiche"];
  budget: LoadedProject["budget"];
  labels: { classes: string[]; organizer: string };
  /** Pièces jointes au moment du dépôt (absent des versions antérieures au lot 2). */
  pieces?: { filename: string; label: string; sha256: string }[];
  fingerprint: string;
  timezone: string;
};

async function buildFacts(project: LoadedProject) {
  return {
    actionType: project.fiche.actionType!,
    cycleIds: project.cycleIds,
    budgetStatus: project.fiche.budgetStatus,
    budget: project.budget,
  };
}

function periodTarget(actor: Actor, project: LoadedProject, includeActor = true) {
  return {
    beneficiaryIds: includeActor ? [project.core.organizerId, actor.memberId] : [project.core.organizerId],
    startDate: project.fiche.startDate,
    endDate: effectiveEndDate(project.fiche),
    actionType: project.fiche.actionType,
    levelIds: project.levelIds,
  };
}

/** Périodes sensibles ou bloquées qui concernent la fiche (pour l'équipe : dérogations de la personne connectée comprises). */
export async function projectPeriodAlerts(db: Db, actor: Actor, projectId: string): Promise<PeriodAlert[]> {
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  return findPeriodAlerts(db, actor, periodTarget(actor, project, access.isTeam));
}

export class IncompleteError extends Error {
  readonly missing: Missing[];
  constructor(missing: Missing[]) {
    super("La fiche est incomplète.");
    this.name = "IncompleteError";
    this.missing = missing;
  }
}

/**
 * Dépose la fiche : contrôle de complétude côté serveur, enregistrement de la
 * version et du circuit applicable, notification du premier responsable.
 */
export async function submitProject(db: Db, actor: Actor, projectId: string): Promise<{ versionNo: number }> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  const { core, fiche } = project;
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut déposer la fiche.");
  if (!access.canEdit) throw conflit("Cette fiche a déjà été déposée.");

  const missing = checkCompleteness(fiche, project.budget);
  if (missing.length > 0) throw new IncompleteError(missing);

  // Périodes bloquées : le dépôt est empêché, sauf dérogation nominative.
  const periods = await findPeriodAlerts(db, actor, periodTarget(actor, project));
  const blocking = periods.filter((p) => p.blocking);
  if (blocking.length > 0) {
    throw new AppError(
      "conflit",
      `Dépôt impossible : ${blocking
        .map((p) => `période bloquée « ${p.period.label} » (${p.period.reason})`)
        .join(" ; ")}. Modifiez la date ou demandez une dérogation à l'administration de l'établissement.`,
    );
  }
  const derogations = periods.filter((p) => p.effect === "blocage" && p.exception);

  const fingerprint = circuitFingerprint(fiche, project.budget);
  const versionNo = core.currentVersion + 1;

  type PlannedStep = RuleStep & {
    status: StepStatus;
    carriedFrom: Step | null;
  };
  let circuit: CircuitSelection;
  let planned: PlannedStep[];
  let recalculated = true;

  const previous = core.currentVersion > 0
    ? await db.maybeOne<{ snapshot: Snapshot; circuit: CircuitSelection }>(
        "select snapshot, circuit from project_versions where project_id = $1 and version_no = $2",
        [projectId, core.currentVersion],
      )
    : null;
  const previousSteps = previous ? await loadSteps(db, projectId, core.currentVersion) : [];
  const complementStep = previousSteps.find((s) => s.status === "complements") ?? null;

  if (
    core.status === "a_completer" &&
    previous &&
    complementStep &&
    previous.snapshot.fingerprint === fingerprint
  ) {
    // Correction sans changement déterminant : le circuit déposé est conservé,
    // les visas déjà accordés sont repris et la fiche revient à la personne
    // qui a demandé la correction.
    recalculated = false;
    circuit = previous.circuit;
    planned = previousSteps.map((s) => {
      const base = { position: s.position, role: s.role, memberId: s.memberId, label: s.label };
      if (s.position < complementStep.position && s.status === "validee") {
        return { ...base, status: "validee" as const, carriedFrom: s };
      }
      if (s.position === complementStep.position) {
        return { ...base, memberId: s.decidedById ?? s.memberId, status: "recue" as const, carriedFrom: null };
      }
      return { ...base, status: "a_venir" as const, carriedFrom: null };
    });
  } else {
    // Premier dépôt, révision, ou changement du type, du coût, des dates ou du
    // public : le circuit est recalculé avec les règles en vigueur et tous les
    // visas sont redemandés.
    const rules = await loadRules(db, actor.schoolId);
    circuit = selectCircuit(rules, await buildFacts(project));
    planned = circuit.steps.map((s, i) => ({
      ...s,
      position: i + 1,
      status: i === 0 ? ("recue" as const) : ("a_venir" as const),
      carriedFrom: null,
    }));
  }

  const pieces = await db.query<{ filename: string; label: string | null; sha256: string }>(
    "select filename, label, sha256 from attachments where project_id = $1 order by uploaded_at",
    [projectId],
  );
  const snapshot: Snapshot = {
    fiche,
    budget: project.budget,
    labels: { classes: project.classNames, organizer: core.organizerName },
    pieces: pieces.map((p) => ({ filename: p.filename, label: p.label ?? "", sha256: p.sha256 })),
    fingerprint,
    timezone: actor.school.timezone,
  };
  await db.query(
    `insert into project_versions (school_id, project_id, version_no, snapshot, circuit, submitted_by)
     values ($1, $2, $3, $4, $5, $6)`,
    [actor.schoolId, projectId, versionNo, JSON.stringify(snapshot), JSON.stringify(circuit), actor.memberId],
  );
  for (const step of planned) {
    const c = step.carriedFrom;
    await db.query(
      `insert into approval_steps
         (school_id, project_id, version_no, position, label, role, member_id, status, carried_from,
          activated_at, opened_at, decided_at, decided_by, decided_role, comment)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               case when $8 = 'recue' then now() else $10::timestamptz end, $11, $12, $13, $14, $15)`,
      [
        actor.schoolId, projectId, versionNo, step.position, step.label, step.role, step.memberId, step.status,
        c?.id ?? null, c?.activatedAt ?? null, c?.openedAt ?? null, c?.decidedAt ?? null,
        c?.decidedById ?? null, c?.decidedRole ?? null, c?.comment ?? null,
      ],
    );
  }
  await db.query(
    `update projects
        set status = 'deposee', current_version = $3, revision_reason = null,
            first_submitted_at = coalesce(first_submitted_at, now()),
            validated_at = null, updated_at = now()
      where school_id = $1 and id = $2`,
    [actor.schoolId, projectId, versionNo],
  );

  const active = planned.find((s) => s.status === "recue")!;
  await logEvent(db, actor, projectId, {
    kind: versionNo === 1 ? "depot" : "nouvelle_version",
    versionNo,
    message:
      versionNo === 1
        ? `Fiche déposée (version 1). ${circuit.reasons.join(" ")}`
        : recalculated
          ? `Nouvelle version ${versionNo} déposée. Le circuit a été recalculé et les visas sont redemandés. ${circuit.reasons.join(" ")}`
          : `Version ${versionNo} déposée après correction. Les visas déjà accordés sont conservés.`,
    data: { mode: circuit.mode, regle: circuit.ruleName, etapes: planned.map((s) => s.label) },
  });

  for (const d of derogations) {
    await logEvent(db, actor, projectId, {
      kind: "derogation",
      versionNo,
      message: `Dépôt pendant la période bloquée « ${d.period.label} » au titre de la dérogation accordée à ${d.exception!.memberName} par ${d.exception!.grantedByName} (${d.exception!.reason}).`,
    });
  }

  const recipients = await eligibleMembers(db, actor, project, active);
  await notify(db, actor.schoolId, recipients.map((r) => r.id), {
    kind: "depot",
    projectId,
    title: `À valider : ${core.title}`,
    body: `${actor.displayName} a déposé la fiche (version ${versionNo}). Étape : ${active.label}.`,
    href: dossierHref(projectId, "validations"),
    dedupeKey: `depot:${projectId}:v${versionNo}:p${active.position}`,
  });
  if (recipients.length === 0) {
    await notifyAdminsNoApprover(db, actor, project, active.label);
  }
  return { versionNo };
}

async function notifyAdminsNoApprover(db: Db, actor: Actor, project: LoadedProject, label: string): Promise<void> {
  const admins = await db.query<{ id: string }>(
    "select id from memberships where school_id = $1 and status = 'actif' and 'admin' = any(roles)",
    [actor.schoolId],
  );
  await notify(db, actor.schoolId, admins.map((a) => a.id), {
    kind: "circuit_bloque",
    projectId: null,
    title: "Circuit sans personne habilitée",
    body: `Aucune personne habilitée ne peut traiter l'étape « ${label} » d'une fiche déposée. Vérifiez les rôles des membres.`,
    href: "/parametres/membres",
    dedupeKey: `circuit_bloque:${project.core.id}:${label}`,
  });
}

// ── Ouverture et décision ────────────────────────────────────────────────────

/** Première ouverture de l'étape par une personne habilitée : « en cours d'examen ». */
export async function openStep(db: Db, actor: Actor, projectId: string): Promise<boolean> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (project.core.status !== "deposee") return false;
  const steps = await loadSteps(db, projectId, project.core.currentVersion);
  const step = currentStep(steps, project.core.currentVersion);
  if (!step || step.status !== "recue") return false;
  if (!stepEligibility(actor, step, project, access).eligible) return false;
  await db.query(
    "update approval_steps set status = 'en_examen', opened_at = now(), opened_by = $2 where id = $1 and status = 'recue'",
    [step.id, actor.memberId],
  );
  await logEvent(db, actor, projectId, {
    kind: "ouverture",
    versionNo: step.versionNo,
    role: step.role,
    message: `Dossier ouvert pour l'étape « ${step.label} ».`,
  });
  return true;
}

export type Decision = "valider" | "complements" | "refuser";

export async function decideStep(
  db: Db,
  actor: Actor,
  input: { projectId: string; stepId: string; versionNo: number; decision: Decision; comment: string },
): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, input.projectId, { lock: true });
  const { core } = project;
  if (core.status !== "deposee") throw conflit("Ce dossier n'attend aucune décision.");
  if (core.currentVersion !== input.versionNo) {
    throw conflit("Une nouvelle version de la fiche a été déposée : rechargez le dossier avant de décider.");
  }
  const steps = await loadSteps(db, input.projectId, core.currentVersion);
  const step = currentStep(steps, core.currentVersion);
  if (!step || step.id !== input.stepId) {
    throw conflit("Cette étape a déjà été traitée ou n'est pas encore ouverte à la décision.");
  }
  const eligibility = stepEligibility(actor, step, project, access);
  if (!eligibility.eligible) throw refuse(eligibility.reason ?? "Vous n'êtes pas habilité à traiter cette étape.");

  const comment = input.comment.trim().slice(0, 4000);
  const version = await db.one<{ circuit: CircuitSelection }>(
    "select circuit from project_versions where project_id = $1 and version_no = $2",
    [input.projectId, core.currentVersion],
  );
  if (input.decision !== "valider" && comment.length < 5) {
    throw invalide(
      input.decision === "complements"
        ? "Précisez ce qui est à corriger ou à joindre."
        : "Le refus doit être motivé.",
    );
  }
  if (input.decision === "valider" && version.circuit.mode === "examen_explicite" && comment.length < 5) {
    throw invalide("Ce dossier relève d'un examen explicite : motivez votre visa.");
  }

  const status: StepStatus =
    input.decision === "valider" ? "validee" : input.decision === "complements" ? "complements" : "refusee";
  const decidedRole = step.role ? ROLE_LABELS[step.role] : "Personne habilitée";
  const updated = await db.query(
    `update approval_steps
        set status = $2, decided_at = now(), decided_by = $3, decided_role = $4, comment = nullif($5, ''),
            opened_at = coalesce(opened_at, now()), opened_by = coalesce(opened_by, $3)
      where id = $1 and status in ('recue', 'en_examen')
      returning id`,
    [step.id, status, actor.memberId, decidedRole, comment],
  );
  // Garde-fou contre toute double décision.
  if (updated.length !== 1) throw conflit("Cette étape a déjà été traitée.");

  const team = [core.organizerId, ...project.fiche.coorganizerIds];
  const role: Role | null = step.role;

  if (input.decision === "valider") {
    const next = steps.find((s) => s.position > step.position && s.status === "a_venir") ?? null;
    if (next) {
      await db.query("update approval_steps set status = 'recue', activated_at = now() where id = $1", [next.id]);
      await logEvent(db, actor, input.projectId, {
        kind: "visa",
        versionNo: step.versionNo,
        role,
        message: `Visa accordé à l'étape « ${step.label} ».${comment ? ` Commentaire : ${comment}` : ""}`,
      });
      const recipients = await eligibleMembers(db, actor, project, next);
      await notify(db, actor.schoolId, recipients.map((r) => r.id), {
        kind: "depot",
        projectId: input.projectId,
        title: `À valider : ${core.title}`,
        body: `Étape : ${next.label}. Visa précédent accordé par ${actor.displayName}.`,
        href: dossierHref(input.projectId, "validations"),
        dedupeKey: `depot:${input.projectId}:v${step.versionNo}:p${next.position}`,
      });
      if (recipients.length === 0) await notifyAdminsNoApprover(db, actor, project, next.label);
      await notify(db, actor.schoolId, team, {
        kind: "visa",
        projectId: input.projectId,
        title: `Visa accordé : ${core.title}`,
        body: `${step.label} — accordé par ${actor.displayName}. Prochaine étape : ${next.label}.`,
        href: dossierHref(input.projectId, "validations"),
        dedupeKey: `visa:${step.id}`,
      });
    } else {
      // Seule la dernière approbation requise rend la fiche « Validée ».
      await db.query(
        "update projects set status = 'validee', validated_at = now(), updated_at = now() where id = $1",
        [input.projectId],
      );
      await logEvent(db, actor, input.projectId, {
        kind: "validation",
        versionNo: step.versionNo,
        role,
        message: `Dernier visa accordé (« ${step.label} ») : la fiche est validée.${comment ? ` Commentaire : ${comment}` : ""}`,
      });
      await notify(db, actor.schoolId, team, {
        kind: "validation",
        projectId: input.projectId,
        title: `Fiche validée : ${core.title}`,
        body: `Tous les visas requis ont été accordés (version ${step.versionNo}).`,
        href: dossierHref(input.projectId),
        dedupeKey: `validation:${input.projectId}:v${step.versionNo}`,
      });
      await notifyVieScolaire(
        db,
        actor,
        { id: input.projectId, title: core.title, cycleIds: project.cycleIds, fiche: project.fiche, version: step.versionNo },
        "validation",
      );
    }
  } else if (input.decision === "complements") {
    await db.query("update projects set status = 'a_completer', updated_at = now() where id = $1", [input.projectId]);
    await logEvent(db, actor, input.projectId, {
      kind: "complements",
      versionNo: step.versionNo,
      role,
      message: `Compléments demandés à l'étape « ${step.label} » : ${comment}`,
    });
    await notify(db, actor.schoolId, team, {
      kind: "complements",
      projectId: input.projectId,
      title: `À compléter : ${core.title}`,
      body: `${actor.displayName} (${decidedRole}) demande : ${comment}`,
      href: dossierHref(input.projectId, "fiche"),
      dedupeKey: `complements:${step.id}`,
    });
  } else {
    await db.query(
      `update projects set status = 'refusee', closed_at = now(), closed_reason = $2, updated_at = now()
        where id = $1`,
      [input.projectId, comment],
    );
    await logEvent(db, actor, input.projectId, {
      kind: "refus",
      versionNo: step.versionNo,
      role,
      message: `Demande refusée à l'étape « ${step.label} ». Motif : ${comment}`,
    });
    await notify(db, actor.schoolId, team, {
      kind: "refus",
      projectId: input.projectId,
      title: `Fiche refusée : ${core.title}`,
      body: `${actor.displayName} (${decidedRole}) — motif : ${comment}`,
      href: dossierHref(input.projectId, "validations"),
      dedupeKey: `refus:${step.id}`,
    });
  }
}

// ── Relance ──────────────────────────────────────────────────────────────────

export function reminderAvailability(
  step: Step,
  delayDays: number,
  now: Date = new Date(),
): { allowed: boolean; availableAt: Date } {
  const since = step.lastReminderAt ?? step.activatedAt ?? now;
  const availableAt = new Date(since.getTime() + delayDays * 24 * 3600 * 1000);
  return { allowed: now.getTime() >= availableAt.getTime(), availableAt };
}

export async function remindStep(db: Db, actor: Actor, projectId: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut relancer le responsable.");
  if (project.core.status !== "deposee") throw conflit("Ce dossier n'attend aucune décision.");
  const steps = await loadSteps(db, projectId, project.core.currentVersion);
  const step = currentStep(steps, project.core.currentVersion);
  if (!step) throw conflit("Aucune étape en attente.");
  const school = await db.one<{ reminder_delay_days: number }>(
    "select reminder_delay_days from schools where id = $1",
    [actor.schoolId],
  );
  const availability = reminderAvailability(step, school.reminder_delay_days);
  if (!availability.allowed) {
    throw conflit(
      `Une relance est possible ${school.reminder_delay_days} jour(s) après la réception ou la dernière relance.`,
    );
  }
  await db.query(
    "update approval_steps set last_reminder_at = now(), reminder_count = reminder_count + 1 where id = $1",
    [step.id],
  );
  const recipients = await eligibleMembers(db, actor, project, step);
  await notify(db, actor.schoolId, recipients.map((r) => r.id), {
    kind: "relance",
    projectId,
    title: `Relance : ${project.core.title}`,
    body: `${actor.displayName} vous relance pour l'étape « ${step.label} ».`,
    href: dossierHref(projectId, "validations"),
    dedupeKey: `relance:${step.id}:${step.reminderCount + 1}`,
  });
  await logEvent(db, actor, projectId, {
    kind: "relance",
    versionNo: step.versionNo,
    message: `Relance envoyée pour l'étape « ${step.label} ».`,
  });
}

// ── Après la validation ──────────────────────────────────────────────────────

/** Confirme la réalisation effective : une date passée ne suffit pas. */
export async function markRealized(db: Db, actor: Actor, projectId: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut confirmer la réalisation.");
  if (project.core.status !== "validee") throw conflit("Seule une fiche validée peut être déclarée réalisée.");
  if (project.fiche.datePending || !project.fiche.startDate) {
    throw conflit("La date de l'action n'est pas encore fixée : ouvrez une révision pour la saisir avant de confirmer la réalisation.");
  }
  await db.query(
    "update projects set status = 'realisee', closed_at = now(), updated_at = now() where id = $1",
    [projectId],
  );
  await logEvent(db, actor, projectId, {
    kind: "realisation",
    versionNo: project.core.currentVersion,
    message: "Réalisation de l'action confirmée.",
  });
}

export async function cancelProject(db: Db, actor: Actor, projectId: string, reason: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  const allowed = access.isTeam || hasRole(actor, "chef_etablissement");
  if (!allowed) throw refuse("Seuls l'équipe du projet et le chef d'établissement peuvent annuler l'action.");
  if (["refusee", "realisee", "annulee"].includes(project.core.status)) {
    throw conflit("Ce dossier est déjà clos.");
  }
  const text = reason.trim().slice(0, 2000);
  if (text.length < 5) throw invalide("Indiquez le motif de l'annulation.");
  await db.query(
    `update projects set status = 'annulee', closed_at = now(), closed_reason = $2, updated_at = now()
      where id = $1`,
    [projectId, text],
  );
  await logEvent(db, actor, projectId, {
    kind: "annulation",
    versionNo: project.core.currentVersion || null,
    message: `Action annulée. Motif : ${text}`,
  });
  if (project.core.status === "validee") {
    await notifyVieScolaire(
      db,
      actor,
      { id: projectId, title: project.core.title, cycleIds: project.cycleIds, fiche: project.fiche, version: project.core.currentVersion },
      "annulation",
    );
  }
  const team = [project.core.organizerId, ...project.fiche.coorganizerIds].filter((id) => id !== actor.memberId);
  await notify(db, actor.schoolId, team, {
    kind: "annulation",
    projectId,
    title: `Action annulée : ${project.core.title}`,
    body: `Par ${actor.displayName}. Motif : ${text}`,
    href: dossierHref(projectId),
    dedupeKey: `annulation:${projectId}`,
  });
}

/**
 * Révision explicite d'une fiche validée : elle redevient modifiable et devra
 * repasser par le circuit. Les visas de la version validée restent attachés à
 * cette version.
 */
export async function openRevision(db: Db, actor: Actor, projectId: string, reason: string): Promise<void> {
  const { project, access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut ouvrir une révision.");
  if (project.core.status !== "validee") throw conflit("Seule une fiche validée peut faire l'objet d'une révision.");
  const text = reason.trim().slice(0, 2000);
  if (text.length < 5) throw invalide("Indiquez le motif de la révision.");
  await db.query(
    "update projects set status = 'en_revision', revision_reason = $2, validated_at = null, updated_at = now() where id = $1",
    [projectId, text],
  );
  await logEvent(db, actor, projectId, {
    kind: "revision",
    versionNo: project.core.currentVersion,
    message: `Révision ouverte sur la version ${project.core.currentVersion} validée. Motif : ${text}`,
  });
}

// ── Section réservée au service financier ────────────────────────────────────

/** Les remarques du service financier ne sont lues ni par l'équipe du projet ni par les simples lecteurs. */
export function seesFinanceNotes(actor: Actor, access: Access): boolean {
  return hasRole(actor, "finance", "chef_etablissement", "proviseur_adjoint", "direction_cycle") && !access.isTeam;
}

export type FinanceSection = {
  lines: FinanceLineInput[];
  totals: FinanceTotals[];
  notes: string;
};

export async function loadFinance(db: Db, projectId: string, notes: string | null): Promise<FinanceSection> {
  const rows = await db.query<{
    label: string;
    amount: string;
    currency: string;
    nature: FinanceLineInput["nature"];
    phase: FinanceLineInput["phase"];
    payer: FinanceLineInput["payer"];
  }>(
    `select label, amount, currency, nature, phase, payer from budget_lines
      where project_id = $1 and section = 'finance' order by sort, created_at`,
    [projectId],
  );
  const lines = rows.map((r) => ({ ...r, amount: Number(r.amount) }));
  return { lines, totals: computeFinance(lines), notes: notes ?? "" };
}

export async function saveFinance(
  db: Db,
  actor: Actor,
  projectId: string,
  input: { lines: FinanceLineInput[]; notes: string },
): Promise<void> {
  const { access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.canEditFinance) {
    throw refuse("Cette section est réservée au service financier.");
  }
  if (input.lines.length > 80) throw invalide("Trop de lignes.");
  const currencies = new Set(
    (await db.query<{ code: string }>("select code from currencies where school_id = $1", [actor.schoolId])).map(
      (c) => c.code,
    ),
  );
  const lines: FinanceLineInput[] = [];
  for (const line of input.lines) {
    const label = String(line.label ?? "").trim().slice(0, 200);
    const amount = typeof line.amount === "number" && Number.isFinite(line.amount) ? line.amount : null;
    if (!label && amount === null) continue;
    if (!label || amount === null || amount < 0) throw invalide("Chaque ligne comporte un libellé et un montant positif.");
    if (!currencies.has(line.currency)) throw invalide("Devise inconnue dans cet établissement.");
    if (!["depense", "recette"].includes(line.nature) || !["previsionnel", "realise"].includes(line.phase)) {
      throw invalide("Ligne invalide.");
    }
    lines.push({
      label,
      amount: Math.round(amount * 100) / 100,
      currency: line.currency,
      nature: line.nature,
      phase: line.phase,
      payer: line.payer === "familles" ? "familles" : "etablissement",
    });
  }
  await db.query("delete from budget_lines where project_id = $1 and section = 'finance'", [projectId]);
  let sort = 0;
  for (const line of lines) {
    await db.query(
      `insert into budget_lines (school_id, project_id, section, nature, phase, label, amount, currency, payer, sort)
       values ($1, $2, 'finance', $3, $4, $5, $6, $7, $8, $9)`,
      [actor.schoolId, projectId, line.nature, line.phase, line.label, line.amount, line.currency, line.payer, sort++],
    );
  }
  await db.query("update projects set finance_notes = nullif($2, ''), updated_at = now() where id = $1", [
    projectId,
    input.notes.trim().slice(0, 4000),
  ]);
  await logEvent(db, actor, projectId, {
    kind: "finance",
    role: "finance",
    message: "Section du service financier mise à jour.",
  });
}

// ── Vue complète du dossier ──────────────────────────────────────────────────

export type DossierEvent = {
  id: string;
  kind: string;
  message: string | null;
  actorName: string;
  actorRole: string | null;
  versionNo: number | null;
  createdAt: Date;
};

export type Dossier = {
  project: LoadedProject;
  access: Access;
  missing: Missing[];
  warnings: string[];
  conflicts: Conflict[];
  /** Périodes sensibles ou bloquées qui concernent cette fiche. */
  periods: PeriodAlert[];
  versions: VersionInfo[];
  steps: Step[];
  current: {
    step: Step;
    canDecide: boolean;
    blockedReason: string | null;
    approvers: string[];
    reminder: { allowed: boolean; availableAt: Date } | null;
  } | null;
  finance: FinanceSection;
  events: DossierEvent[];
};

export async function getDossier(db: Db, actor: Actor, projectId: string): Promise<Dossier> {
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  const { core } = project;

  const versionRows = await db.query<{
    version_no: number;
    submitted_at: Date;
    circuit: CircuitSelection;
    submitted_by_name: string;
  }>(
    `select v.version_no, v.submitted_at, v.circuit, m.display_name as submitted_by_name
       from project_versions v join memberships m on m.id = v.submitted_by
      where v.project_id = $1 order by v.version_no`,
    [projectId],
  );
  const steps = await loadSteps(db, projectId);
  const step = core.status === "deposee" ? currentStep(steps, core.currentVersion) : null;

  let current: Dossier["current"] = null;
  if (step) {
    const eligibility = stepEligibility(actor, step, project, access);
    const approvers = await eligibleMembers(db, actor, project, step);
    current = {
      step,
      canDecide: eligibility.eligible,
      blockedReason: eligibility.reason,
      approvers: approvers.map((a) => a.name),
      reminder: access.isTeam ? reminderAvailability(step, actor.school.reminderDelayDays) : null,
    };
  }

  const eventRows = await db.query<{
    id: string;
    kind: string;
    message: string | null;
    actor_name: string;
    actor_role: string | null;
    version_no: number | null;
    created_at: Date;
  }>(
    `select id, kind, message, actor_name, actor_role, version_no, created_at
       from project_events where project_id = $1 order by created_at desc, id`,
    [projectId],
  );

  const editable = access.canEdit;
  return {
    project,
    access,
    missing: editable ? checkCompleteness(project.fiche, project.budget) : [],
    warnings: editable ? completenessWarnings(project.fiche) : [],
    conflicts: ["refusee", "annulee", "realisee"].includes(core.status) ? [] : await findConflicts(db, actor, projectId),
    periods: ["refusee", "annulee", "realisee"].includes(core.status) ? [] : await findPeriodAlerts(db, actor, periodTarget(actor, project, access.isTeam)),
    versions: versionRows.map((v) => ({
      versionNo: v.version_no,
      submittedAt: v.submitted_at,
      submittedByName: v.submitted_by_name,
      circuit: v.circuit,
    })),
    steps,
    current,
    finance: await loadFinance(db, projectId, core.financeNotes),
    events: eventRows.map((e) => ({
      id: e.id,
      kind: e.kind,
      message: e.message,
      actorName: e.actor_name,
      actorRole: e.actor_role,
      versionNo: e.version_no,
      createdAt: e.created_at,
    })),
  };
}

/** Contenu figé d'une version déposée (lecture seule). */
export async function getVersionSnapshot(
  db: Db,
  actor: Actor,
  projectId: string,
  versionNo: number,
): Promise<{ snapshot: Snapshot; submittedAt: Date }> {
  await loadVisibleProject(db, actor, projectId);
  const row = await db.maybeOne<{ snapshot: Snapshot; submitted_at: Date }>(
    "select snapshot, submitted_at from project_versions where project_id = $1 and version_no = $2",
    [projectId, versionNo],
  );
  if (!row) throw introuvable("Version introuvable.");
  return { snapshot: row.snapshot, submittedAt: row.submitted_at };
}
