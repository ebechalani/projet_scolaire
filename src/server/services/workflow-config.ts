// Paramètres > Circuits de validation : règles, étapes, aperçu.

import { z } from "zod";
import { requireRole, type Actor } from "../actor";
import type { Db } from "../db";
import { conflit, introuvable, invalide } from "../errors";
import { computeBudget } from "@/domain/budget";
import { selectCircuit, type CircuitSelection, type Rule, type RuleStep } from "@/domain/circuit";
import { ACTION_TYPES, ROLE_LABELS, VISA_ROLES, type ActionType, type VisaRole } from "@/domain/referentiel";

type RuleRow = {
  id: string;
  name: string;
  action_type: ActionType | null;
  cycle_id: string | null;
  budget_mode: Rule["budgetMode"];
  criterion: Rule["criterion"];
  currency: string | null;
  amount_min: string | null;
  amount_max: string | null;
  is_default: boolean;
  active: boolean;
};

/** Lecture des règles : nécessaire au dépôt d'une fiche, donc ouverte aux membres. */
export async function loadRules(db: Db, schoolId: string): Promise<Rule[]> {
  const rows = await db.query<RuleRow>(
    `select id, name, action_type, cycle_id, budget_mode, criterion, currency, amount_min, amount_max,
            is_default, active
       from workflow_rules where school_id = $1
      order by is_default, created_at`,
    [schoolId],
  );
  const steps = await db.query<{
    rule_id: string;
    position: number;
    role: VisaRole | null;
    member_id: string | null;
    label: string;
  }>(
    "select rule_id, position, role, member_id, label from workflow_rule_steps where school_id = $1 order by rule_id, position",
    [schoolId],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    actionType: r.action_type,
    cycleId: r.cycle_id,
    budgetMode: r.budget_mode,
    criterion: r.criterion,
    currency: r.currency,
    amountMin: r.amount_min === null ? null : Number(r.amount_min),
    amountMax: r.amount_max === null ? null : Number(r.amount_max),
    isDefault: r.is_default,
    active: r.active,
    steps: steps
      .filter((s) => s.rule_id === r.id)
      .map((s): RuleStep => ({ position: s.position, role: s.role, memberId: s.member_id, label: s.label })),
  }));
}

const amount = z
  .number()
  .nullable()
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Montant invalide.");

const ruleSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Donnez un nom à la règle.").max(200),
  actionType: z.enum(ACTION_TYPES).nullable(),
  cycleId: z.uuid().nullable(),
  budgetMode: z.enum(["indifferent", "gratuit", "montant"]),
  criterion: z.enum(["cout_total", "part_ecole"]).nullable(),
  currency: z.string().nullable(),
  amountMin: amount,
  amountMax: amount,
  active: z.boolean().default(true),
  steps: z
    .array(
      z.object({
        role: z.enum(VISA_ROLES).nullable(),
        memberId: z.uuid().nullable(),
        label: z.string().trim().max(200).default(""),
      }),
    )
    .min(1, "Un circuit comporte au moins une étape.")
    .max(8, "Un circuit comporte au plus huit étapes."),
});
export type RuleInput = z.input<typeof ruleSchema>;

export async function saveRule(db: Db, actor: Actor, input: RuleInput): Promise<string> {
  requireRole(actor, "admin");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) throw invalide(parsed.error.issues[0]?.message ?? "Saisie invalide.");
  const d = parsed.data;

  let existing: { is_default: boolean } | null = null;
  if (d.id) {
    existing = await db.maybeOne<{ is_default: boolean }>(
      "select is_default from workflow_rules where school_id = $1 and id = $2 for update",
      [actor.schoolId, d.id],
    );
    if (!existing) throw introuvable("Règle introuvable.");
  }
  const isDefault = existing?.is_default ?? false;

  if (isDefault) {
    // Le circuit par défaut s'applique sans condition.
    d.actionType = null;
    d.cycleId = null;
    d.budgetMode = "indifferent";
    d.active = true;
  }
  if (d.budgetMode === "montant") {
    if (!d.criterion) throw invalide("Choisissez le critère budgétaire (coût total ou part de l'école).");
    if (!d.currency) throw invalide("Choisissez la devise de la règle.");
    const currency = await db.maybeOne("select 1 from currencies where school_id = $1 and code = $2", [
      actor.schoolId,
      d.currency,
    ]);
    if (!currency) throw invalide("Devise inconnue dans cet établissement.");
    if (d.amountMin === null && d.amountMax === null) {
      throw invalide("Indiquez au moins une borne de montant (minimum ou maximum).");
    }
    if (d.amountMin !== null && d.amountMax !== null && d.amountMax <= d.amountMin) {
      throw invalide("Le montant maximum doit être supérieur au montant minimum.");
    }
  } else {
    d.criterion = null;
    d.currency = null;
    d.amountMin = null;
    d.amountMax = null;
  }
  if (d.cycleId) {
    const cycle = await db.maybeOne("select 1 from cycles where school_id = $1 and id = $2", [actor.schoolId, d.cycleId]);
    if (!cycle) throw invalide("Cycle inconnu.");
  }

  const steps: { role: VisaRole | null; memberId: string | null; label: string }[] = [];
  for (const step of d.steps) {
    if ((step.role === null) === (step.memberId === null)) {
      throw invalide("Chaque étape désigne soit un rôle, soit une personne habilitée.");
    }
    let label = step.label;
    if (step.memberId) {
      const member = await db.maybeOne<{ display_name: string }>(
        "select display_name from memberships where school_id = $1 and id = $2 and status <> 'desactive'",
        [actor.schoolId, step.memberId],
      );
      if (!member) throw invalide("Personne inconnue ou désactivée.");
      if (!label) label = `Visa de ${member.display_name}`;
    } else if (!label) {
      label = `Visa — ${ROLE_LABELS[step.role!]}`;
    }
    steps.push({ role: step.role, memberId: step.memberId, label });
  }

  let ruleId = d.id;
  if (ruleId) {
    await db.query(
      `update workflow_rules
          set name = $3, action_type = $4, cycle_id = $5, budget_mode = $6, criterion = $7, currency = $8,
              amount_min = $9, amount_max = $10, active = $11, updated_at = now()
        where school_id = $1 and id = $2`,
      [actor.schoolId, ruleId, d.name, d.actionType, d.cycleId, d.budgetMode, d.criterion, d.currency, d.amountMin, d.amountMax, d.active],
    );
    await db.query("delete from workflow_rule_steps where school_id = $1 and rule_id = $2", [actor.schoolId, ruleId]);
  } else {
    const row = await db.one<{ id: string }>(
      `insert into workflow_rules
         (school_id, name, action_type, cycle_id, budget_mode, criterion, currency, amount_min, amount_max, active)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [actor.schoolId, d.name, d.actionType, d.cycleId, d.budgetMode, d.criterion, d.currency, d.amountMin, d.amountMax, d.active],
    );
    ruleId = row.id;
  }
  for (let i = 0; i < steps.length; i++) {
    await db.query(
      `insert into workflow_rule_steps (school_id, rule_id, position, role, member_id, label)
       values ($1, $2, $3, $4, $5, $6)`,
      [actor.schoolId, ruleId, i + 1, steps[i].role, steps[i].memberId, steps[i].label],
    );
  }
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, $3, 'workflow_rule', $4, $5)`,
    [
      actor.schoolId,
      actor.userId,
      d.id ? "circuit.regle_modifiee" : "circuit.regle_creee",
      ruleId,
      JSON.stringify({ nom: d.name, etapes: steps.map((s) => s.label) }),
    ],
  );
  return ruleId;
}

export async function deleteRule(db: Db, actor: Actor, ruleId: string): Promise<void> {
  requireRole(actor, "admin");
  const rule = await db.maybeOne<{ is_default: boolean; name: string }>(
    "select is_default, name from workflow_rules where school_id = $1 and id = $2",
    [actor.schoolId, ruleId],
  );
  if (!rule) throw introuvable("Règle introuvable.");
  if (rule.is_default) throw conflit("Le circuit par défaut ne peut pas être supprimé.");
  await db.query("delete from workflow_rules where school_id = $1 and id = $2", [actor.schoolId, ruleId]);
  await db.query(
    `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
     values ($1, $2, 'circuit.regle_supprimee', 'workflow_rule', $3, $4)`,
    [actor.schoolId, actor.userId, ruleId, JSON.stringify({ nom: rule.name })],
  );
}

export type PreviewInput = {
  actionType: ActionType;
  cycleId: string | null;
  budgetStatus: "gratuit" | "chiffre" | "inconnu";
  currency: string | null;
  schoolAmount: number | null;
  familiesAmount: number | null;
};

/** Aperçu du circuit obtenu pour une fiche test (aucune donnée enregistrée). */
export async function previewCircuit(db: Db, actor: Actor, input: PreviewInput): Promise<CircuitSelection> {
  requireRole(actor, "admin");
  const rules = await loadRules(db, actor.schoolId);
  const lines =
    input.budgetStatus === "chiffre" && input.currency
      ? [
          { label: "École", amount: input.schoolAmount ?? 0, currency: input.currency, basis: "global" as const, payer: "etablissement" as const },
          { label: "Familles", amount: input.familiesAmount ?? 0, currency: input.currency, basis: "global" as const, payer: "familles" as const },
        ]
      : [];
  return selectCircuit(rules, {
    actionType: input.actionType,
    cycleIds: input.cycleId ? [input.cycleId] : [],
    budgetStatus: input.budgetStatus,
    budget: computeBudget(lines, null),
  });
}
