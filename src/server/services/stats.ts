// Statistiques, détail des fiches, export CSV, bilan annuel et recherche dans
// les archives. Tout est calculé sur les fiches que la personne a le droit
// d'ouvrir (même règle que pour un dossier), dans son établissement uniquement.

import type { Actor } from "../actor";
import { named, type Db } from "../db";
import { actorParams, SQL_VISIBLE } from "./projects";
import { computeBudget, toCents, type BudgetLineInput } from "@/domain/budget";
import { toCsv } from "@/domain/csv";
import { formatInstant, isIsoDate } from "@/domain/dates";
import { searchTerms } from "@/domain/recherche";
import {
  ACTION_TYPES,
  FORMATIONS,
  PROJECT_STATUSES,
  ROLE_LABELS,
  type ActionType,
  type BudgetStatus,
  type Formation,
  type ProjectStatus,
} from "@/domain/referentiel";
import {
  computeStats,
  currenciesOf,
  detailHeaders,
  detailRow,
  writeAnnualReport,
  type AnnualReport,
  type StatProject,
  type Stats,
} from "@/domain/statistiques";

export type ProjectFilters = {
  yearId: string;
  from: string;
  to: string;
  actionType: string;
  status: string;
  cycleId: string;
  levelId: string;
  classId: string;
  teacherId: string;
  disciplineId: string;
  axisId: string;
  pathId: string;
  odd: number;
  formation: string;
  /** Mots-clés (recherche dans les archives). */
  q: string;
};

/** Noms des paramètres d'adresse, en français. */
const PARAMS: Record<keyof ProjectFilters, string> = {
  yearId: "annee",
  from: "du",
  to: "au",
  actionType: "type",
  status: "statut",
  cycleId: "cycle",
  levelId: "niveau",
  classId: "classe",
  teacherId: "enseignant",
  disciplineId: "discipline",
  axisId: "axe",
  pathId: "parcours",
  odd: "odd",
  formation: "formation",
  q: "q",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lit les filtres d'une adresse ; toute valeur inattendue est ignorée. */
export function parseProjectFilters(params: Record<string, string | string[] | undefined> | URLSearchParams): ProjectFilters {
  const get = (key: keyof ProjectFilters): string => {
    const value = params instanceof URLSearchParams ? params.get(PARAMS[key]) : params[PARAMS[key]];
    return typeof value === "string" ? value.trim() : "";
  };
  const id = (key: keyof ProjectFilters) => (UUID.test(get(key)) ? get(key) : "");
  const oneOf = (key: keyof ProjectFilters, values: readonly string[]) => (values.includes(get(key)) ? get(key) : "");
  const date = (key: keyof ProjectFilters) => (isIsoDate(get(key)) ? get(key) : "");
  const odd = Number(get("odd"));
  return {
    yearId: id("yearId"),
    from: date("from"),
    to: date("to"),
    actionType: oneOf("actionType", ACTION_TYPES),
    status: oneOf("status", PROJECT_STATUSES),
    cycleId: id("cycleId"),
    levelId: id("levelId"),
    classId: id("classId"),
    teacherId: id("teacherId"),
    disciplineId: id("disciplineId"),
    axisId: id("axisId"),
    pathId: id("pathId"),
    odd: Number.isInteger(odd) && odd >= 1 && odd <= 17 ? odd : 0,
    formation: oneOf("formation", FORMATIONS),
    q: get("q").slice(0, 120),
  };
}

/** Chaîne de requête correspondant aux filtres actifs (liens d'export). */
export function filtersQuery(filters: ProjectFilters, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams();
  for (const key of Object.keys(PARAMS) as (keyof ProjectFilters)[]) {
    const value = filters[key];
    if (value !== "" && value !== 0) query.set(PARAMS[key], String(value));
  }
  for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
  return query.toString();
}

export function activeFilterCount(filters: ProjectFilters): number {
  return (Object.keys(PARAMS) as (keyof ProjectFilters)[]).filter((k) => filters[k] !== "" && filters[k] !== 0).length;
}

type Scope = "statistiques" | "archives";

const ROW_LIMIT = 5000;

type Row = {
  id: string;
  title: string;
  action_type: ActionType | null;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  headcount: number | null;
  budget_status: BudgetStatus;
  details: { disciplineIds?: string[]; axisIds?: string[]; pathIds?: string[]; odd?: number[]; formation?: Formation };
  first_submitted_at: Date | null;
  archived_at: Date | null;
  year_label: string | null;
  organizer_id: string;
  organizer_name: string;
  coorganizers: { id: string; name: string }[];
  public: { class: string; level: string; level_id: string; cycle: string; cycle_id: string }[];
  budget_lines: { label: string; amount: number; currency: string; basis: BudgetLineInput["basis"]; payer: BudgetLineInput["payer"] }[];
  realized_lines: { amount: number; currency: string; payer: "etablissement" | "familles" }[];
  first_decision_at: Date | null;
  has_review: boolean;
  review_participants: number | null;
  review_indicator: string | null;
};

function unique<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

/**
 * Fiches accessibles répondant aux filtres. `statistiques` : toute fiche
 * déposée au moins une fois. `archives` : dossiers clos ou archivés.
 */
async function loadProjects(db: Db, actor: Actor, filters: ProjectFilters, scope: Scope): Promise<{ projects: StatProject[]; truncated: boolean }> {
  const terms = scope === "archives" ? searchTerms(filters.q) : [];
  const termParams = Object.fromEntries(terms.map((t, i) => [`t${i}`, t]));
  const [sql, params] = named(
    `select p.id, p.title, p.action_type, p.status, p.start_date, coalesce(p.end_date, p.start_date) as end_date,
            p.headcount, p.budget_status, p.details, p.first_submitted_at, p.archived_at,
            y.label as year_label, o.id as organizer_id, o.display_name as organizer_name,
            (select coalesce(json_agg(json_build_object('id', m.id, 'name', m.display_name) order by m.display_name), '[]')
               from project_people pp join memberships m on m.id = pp.member_id
              where pp.project_id = p.id and pp.kind = 'coorganisateur') as coorganizers,
            (select coalesce(json_agg(json_build_object('class', c.name, 'level', l.name, 'level_id', l.id,
                                                        'cycle', cy.name, 'cycle_id', cy.id) order by c.sort, c.name), '[]')
               from project_classes pc
               join classes c on c.id = pc.class_id
               join levels l on l.id = c.level_id
               join cycles cy on cy.id = l.cycle_id
              where pc.project_id = p.id) as public,
            (select coalesce(json_agg(json_build_object('label', b.label, 'amount', b.amount, 'currency', b.currency,
                                                        'basis', b.basis, 'payer', b.payer) order by b.sort), '[]')
               from budget_lines b where b.project_id = p.id and b.section = 'organisateur') as budget_lines,
            (select coalesce(json_agg(json_build_object('amount', b.amount, 'currency', b.currency, 'payer', b.payer)), '[]')
               from budget_lines b
              where b.project_id = p.id and b.section = 'finance' and b.phase = 'realise' and b.nature = 'depense') as realized_lines,
            (select min(e.created_at) from project_events e
              where e.project_id = p.id and e.kind in ('validation', 'refus')) as first_decision_at,
            (r.project_id is not null) as has_review, r.participants as review_participants, r.indicator_label as review_indicator
       from projects p
       join memberships o on o.id = p.organizer_id
       left join school_years y on y.id = p.school_year_id
       left join project_reviews r on r.project_id = p.id
       left join lateral (
         select app.fold(concat_ws(' ',
                  p.title, p.location, o.display_name,
                  p.details->>'description', p.details->>'objectifs', p.details->>'justification',
                  p.details->>'programme', p.details->>'intervenants', p.details->>'competences',
                  (select string_agg(c.name, ' ') from project_classes pc join classes c on c.id = pc.class_id where pc.project_id = p.id),
                  (select string_agg(d.title || ' ' || d.content, ' ') from documents d where d.project_id = p.id),
                  r.observations, r.improvements, r.indicator_label)) as body
          where :search
       ) st on true
      where p.school_id = :school
        and ${SQL_VISIBLE}
        and ${scope === "archives" ? "(p.archived_at is not null or p.status in ('realisee', 'annulee', 'refusee'))" : "p.current_version > 0"}
        and (:year = '' or p.school_year_id::text = :year)
        and (nullif(:from, '')::date is null or coalesce(p.end_date, p.start_date) >= nullif(:from, '')::date)
        and (nullif(:to, '')::date is null or p.start_date <= nullif(:to, '')::date)
        and (:action_type = '' or p.action_type = :action_type)
        and (:status = '' or p.status = :status)
        and (:cycle = '' or exists (
              select 1 from project_classes pc join classes c on c.id = pc.class_id join levels l on l.id = c.level_id
               where pc.project_id = p.id and l.cycle_id::text = :cycle))
        and (:level = '' or exists (
              select 1 from project_classes pc join classes c on c.id = pc.class_id
               where pc.project_id = p.id and c.level_id::text = :level))
        and (:class = '' or exists (
              select 1 from project_classes pc where pc.project_id = p.id and pc.class_id::text = :class))
        and (:teacher = '' or p.organizer_id::text = :teacher or exists (
              select 1 from project_people pp
               where pp.project_id = p.id and pp.kind = 'coorganisateur' and pp.member_id::text = :teacher))
        and (:discipline = '' or coalesce(p.details->'disciplineIds', '[]'::jsonb) @> to_jsonb(:discipline::text))
        and (:axis = '' or coalesce(p.details->'axisIds', '[]'::jsonb) @> to_jsonb(:axis::text))
        and (:path = '' or coalesce(p.details->'pathIds', '[]'::jsonb) @> to_jsonb(:path::text))
        and (:odd::int = 0 or coalesce(p.details->'odd', '[]'::jsonb) @> to_jsonb(:odd::int))
        and (:formation = '' or coalesce(p.details->>'formation', 'aucune') = :formation)
        ${terms.map((_, i) => `and st.body like '%' || :t${i} || '%'`).join("\n        ")}
      order by p.start_date desc nulls last, p.title
      limit ${ROW_LIMIT + 1}`,
    {
      ...actorParams(actor),
      ...termParams,
      // Le texte de recherche n'est construit que si des mots-clés sont fournis.
      search: terms.length > 0,
      year: filters.yearId,
      from: filters.from,
      to: filters.to,
      action_type: filters.actionType,
      status: filters.status,
      cycle: filters.cycleId,
      level: filters.levelId,
      class: filters.classId,
      teacher: filters.teacherId,
      discipline: filters.disciplineId,
      axis: filters.axisId,
      path: filters.pathId,
      odd: filters.odd,
      formation: filters.formation,
    },
  );
  const rows = await db.query<Row>(sql, params);
  const refs = await db.query<{ id: string; label: string }>("select id, label from ref_items where school_id = $1", [actor.schoolId]);
  const labels = new Map(refs.map((r) => [r.id, r.label]));
  const withLabels = (ids: string[] | undefined) => (ids ?? []).flatMap((id) => (labels.has(id) ? [{ id, label: labels.get(id)! }] : []));

  const projects = rows.slice(0, ROW_LIMIT).map((r): StatProject => {
    const lines = r.budget_lines.map((l) => ({ ...l, amount: Number(l.amount) }));
    const realized = new Map<string, { currency: string; schoolCents: number; familiesCents: number }>();
    for (const line of r.realized_lines) {
      const entry = realized.get(line.currency) ?? { currency: line.currency, schoolCents: 0, familiesCents: 0 };
      if (line.payer === "familles") entry.familiesCents += toCents(Number(line.amount));
      else entry.schoolCents += toCents(Number(line.amount));
      realized.set(line.currency, entry);
    }
    return {
      id: r.id,
      title: r.title || "(sans titre)",
      actionType: r.action_type,
      status: r.status,
      yearLabel: r.year_label,
      startDate: r.start_date,
      endDate: r.end_date,
      organizer: { id: r.organizer_id, name: r.organizer_name },
      coorganizers: r.coorganizers,
      classNames: r.public.map((c) => c.class),
      levels: unique(r.public.map((c) => ({ id: c.level_id, label: c.level }))),
      cycles: unique(r.public.map((c) => ({ id: c.cycle_id, label: c.cycle }))),
      disciplines: withLabels(r.details.disciplineIds),
      axes: withLabels(r.details.axisIds),
      paths: withLabels(r.details.pathIds),
      odd: Array.isArray(r.details.odd) ? r.details.odd.filter((n) => Number.isInteger(n)) : [],
      formation: (FORMATIONS as readonly string[]).includes(r.details.formation ?? "") ? r.details.formation! : "aucune",
      headcount: r.headcount,
      budgetStatus: r.budget_status,
      budget: computeBudget(r.budget_status === "chiffre" ? lines : [], r.headcount),
      realized: [...realized.values()],
      firstSubmittedAt: r.first_submitted_at,
      firstDecisionAt: r.first_decision_at,
      review: r.has_review ? { participants: r.review_participants, hasIndicator: !!r.review_indicator } : null,
      archived: r.archived_at !== null,
    };
  });
  return { projects, truncated: rows.length > ROW_LIMIT };
}

/** Périmètre en clair : les chiffres ne couvrent que ce que la personne peut ouvrir. */
export function scopeLabel(actor: Actor): string {
  return `fiches déposées auxquelles ${actor.displayName} a accès (${actor.roles.map((r) => ROLE_LABELS[r].toLowerCase()).join(", ")})`;
}

export type Statistics = { stats: Stats; projects: StatProject[]; truncated: boolean };

export async function getStatistics(db: Db, actor: Actor, filters: ProjectFilters): Promise<Statistics> {
  const { projects, truncated } = await loadProjects(db, actor, { ...filters, q: "" }, "statistiques");
  return { stats: computeStats(projects), projects, truncated };
}

/** Détail des fiches accessibles, au format CSV lisible par Excel. */
export async function statisticsCsv(db: Db, actor: Actor, filters: ProjectFilters): Promise<string> {
  const { projects } = await loadProjects(db, actor, { ...filters, q: "" }, "statistiques");
  const currencies = currenciesOf(projects);
  const instant = (d: Date) => formatInstant(d, actor.school.timezone);
  return toCsv(detailHeaders(currencies), projects.map((p) => detailRow(p, currencies, instant)));
}

export type AnnualReportView = { report: AnnualReport; stats: Stats; yearLabel: string };

/** Bilan annuel rédigé à partir des seuls chiffres calculés (aucune IA, aucun envoi externe). */
export async function getAnnualReport(db: Db, actor: Actor, yearId: string, today: string): Promise<AnnualReportView | null> {
  if (!UUID.test(yearId)) return null;
  const year = await db.maybeOne<{ label: string }>("select label from school_years where school_id = $1 and id = $2", [actor.schoolId, yearId]);
  if (!year) return null;
  const filters = { ...parseProjectFilters({}), yearId };
  const { stats } = await getStatistics(db, actor, filters);
  return {
    stats,
    yearLabel: year.label,
    report: writeAnnualReport({ schoolName: actor.school.name, yearLabel: year.label, stats, scope: scopeLabel(actor), today }),
  };
}

/** Recherche dans les archives : dossiers clos ou archivés, par année, mots-clés et filtres. */
export async function searchArchives(db: Db, actor: Actor, filters: ProjectFilters): Promise<{ projects: StatProject[]; truncated: boolean; terms: string[] }> {
  const result = await loadProjects(db, actor, filters, "archives");
  return { ...result, terms: searchTerms(filters.q) };
}
