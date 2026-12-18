import { FicheForm, type FicheFormOptions } from "@/components/fiche-form";
import { FicheView } from "@/components/fiche-view";
import { Alert } from "@/components/ui";
import { FORM_STEPS, type FormStepKey } from "@/domain/fiche";
import { PROJECT_STATUS_LABELS } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { loadDossier } from "@/server/dossier";
import { loadFicheContext } from "@/server/fiche-labels";

export default async function FichePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const { actor, dossier } = await loadDossier(id);
  const { core, fiche, budget } = dossier.project;
  const { refs, directory, names } = await asActor(actor, (db) => loadFicheContext(db, actor));

  if (!dossier.access.canEdit) {
    return (
      <div className="space-y-4">
        <Alert tone="neutral" title="Fiche en lecture seule">
          <p>
            {dossier.access.isTeam
              ? `Statut : ${PROJECT_STATUS_LABELS[core.status]}. La fiche n'est modifiable qu'en brouillon, après une demande de compléments ou pendant une révision.`
              : "Seule l'équipe du projet peut modifier cette fiche."}
          </p>
        </Alert>
        <FicheView fiche={fiche} budget={budget} labels={{ names, organizerName: core.organizerName }} />
      </div>
    );
  }

  const keep = (active: boolean, id: string, selected: string[]) => active || selected.includes(id);
  const items = (kind: string, selected: string[]) =>
    refs.items.filter((i) => i.kind === kind && keep(i.active, i.id, selected)).map((i) => ({ id: i.id, label: i.label }));
  const others = directory.filter((m) => m.id !== core.organizerId);
  const options: FicheFormOptions = {
    years: refs.years.map((y) => ({ id: y.id, label: y.label })),
    cycles: refs.cycles.map((c) => ({
      id: c.id,
      name: c.name,
      levels: refs.levels
        .filter((l) => l.cycleId === c.id)
        .map((l) => ({
          id: l.id,
          name: l.name,
          classes: refs.classes.filter((k) => k.levelId === l.id && keep(k.active, k.id, fiche.classIds)).map((k) => ({ id: k.id, name: k.name })),
        })),
    })),
    disciplines: items("discipline", fiche.disciplineIds),
    axes: items("axe", fiche.axisIds),
    objectifsPE: items("objectif_pe", fiche.peObjectiveIds),
    parcours: items("parcours", fiche.pathIds),
    competences: items("competence", fiche.competenceIds),
    evenements: items("evenement", fiche.eventId ? [fiche.eventId] : []),
    salles: items("salle", fiche.roomId ? [fiche.roomId] : []),
    currencies: refs.currencies.filter((c) => c.active).map((c) => c.code),
    teachers: others.filter((m) => m.roles.includes("enseignant")).map((m) => ({ id: m.id, label: m.displayName })),
    staff: others.map((m) => ({ id: m.id, label: m.displayName })),
  };
  const requested = typeof query.etape === "string" ? query.etape : "";
  const initialStep = (FORM_STEPS.find((s) => s.key === requested)?.key ?? "identification") as FormStepKey;
  const initialField = typeof query.champ === "string" && /^[a-zA-Z]+$/.test(query.champ) ? query.champ : null;

  return (
    <FicheForm
      projectId={id}
      initial={fiche}
      options={options}
      organizerName={core.organizerName}
      organizerId={core.organizerId}
      resubmission={core.currentVersion > 0}
      initialStep={initialStep}
      initialField={initialField}
      initialConflicts={dossier.conflicts}
      initialPeriods={dossier.periods}
    />
  );
}
