import Link from "next/link";
import {
  ACTION_TYPE_LABELS,
  ACTION_TYPES,
  FORMATION_LABELS,
  FORMATIONS,
  ODD,
  PROJECT_STATUS_LABELS,
  type ProjectStatus,
} from "@/domain/referentiel";
import type { Referentials } from "@/server/services/referentials";
import type { ProjectFilters } from "@/server/services/stats";

type Option = { value: string; label: string };

function Select({ name, label, value, options, all = "Tous" }: { name: string; label: string; value: string; options: Option[]; all?: string }) {
  return (
    <label>
      <span className="label">{label}</span>
      <select name={name} defaultValue={value} className="input">
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Filtres communs aux statistiques et aux archives. Un simple formulaire GET :
 * les filtres restent dans l'adresse, qui peut être enregistrée ou partagée
 * (elle ne donne accès à rien de plus que les droits de la personne).
 */
export function ProjectFiltersForm({
  action,
  filters,
  refs,
  teachers,
  statuses,
  keywords = false,
  active,
}: {
  action: string;
  filters: ProjectFilters;
  refs: Referentials;
  teachers: { id: string; displayName: string }[];
  statuses: ProjectStatus[];
  keywords?: boolean;
  active: number;
}) {
  const items = (kind: string) => refs.items.filter((i) => i.kind === kind).map((i) => ({ value: i.id, label: i.label }));
  const cycleOf = (levelId: string) => refs.cycles.find((c) => c.id === refs.levels.find((l) => l.id === levelId)?.cycleId)?.name ?? "";
  return (
    <form action={action} className="space-y-3 text-sm">
      {keywords ? (
        <label className="block">
          <span className="label">Mots-clés</span>
          <input name="q" defaultValue={filters.q} className="input" placeholder="musée, théâtre, nom d'un enseignant, d'une classe…" />
          <span className="hint">
            Recherche dans l&apos;intitulé, le lieu, la description, les objectifs, le programme, les documents et le bilan. Les accents et les majuscules sont ignorés ; tous
            les mots doivent être présents.
          </span>
        </label>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select name="annee" label="Année scolaire" value={filters.yearId} all="Toutes" options={refs.years.map((y) => ({ value: y.id, label: y.label }))} />
        <label>
          <span className="label">Du</span>
          <input type="date" name="du" defaultValue={filters.from} className="input" />
        </label>
        <label>
          <span className="label">Au</span>
          <input type="date" name="au" defaultValue={filters.to} className="input" />
        </label>
        <Select name="type" label="Type d'action" value={filters.actionType} options={ACTION_TYPES.map((t) => ({ value: t, label: ACTION_TYPE_LABELS[t] }))} />
        <Select name="statut" label="Statut" value={filters.status} options={statuses.map((s) => ({ value: s, label: PROJECT_STATUS_LABELS[s] }))} />
        <Select name="cycle" label="Cycle" value={filters.cycleId} options={refs.cycles.map((c) => ({ value: c.id, label: c.name }))} />
        <Select name="niveau" label="Niveau" value={filters.levelId} options={refs.levels.map((l) => ({ value: l.id, label: l.name }))} />
        <Select
          name="classe"
          label="Classe"
          value={filters.classId}
          all="Toutes"
          options={refs.classes.map((c) => ({ value: c.id, label: `${c.name}${cycleOf(c.levelId) ? ` (${cycleOf(c.levelId)})` : ""}` }))}
        />
        <Select name="enseignant" label="Enseignant" value={filters.teacherId} options={teachers.map((t) => ({ value: t.id, label: t.displayName }))} />
        <Select name="discipline" label="Discipline" value={filters.disciplineId} all="Toutes" options={items("discipline")} />
        <Select name="axe" label="Axe du projet d'établissement" value={filters.axisId} options={items("axe")} />
        <Select name="parcours" label="Parcours éducatif" value={filters.pathId} options={items("parcours")} />
        <Select name="odd" label="ODD" value={filters.odd ? String(filters.odd) : ""} options={ODD.map((o) => ({ value: String(o.n), label: `${o.n}. ${o.label}` }))} />
        <Select name="formation" label="Formation liée au projet" value={filters.formation} all="Toutes" options={FORMATIONS.map((f) => ({ value: f, label: FORMATION_LABELS[f] }))} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary">
          {keywords ? "Rechercher" : "Appliquer les filtres"}
        </button>
        {active > 0 ? (
          <Link href={action} className="btn-ghost">
            Effacer {active > 1 ? `les ${active} filtres` : "le filtre"}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
