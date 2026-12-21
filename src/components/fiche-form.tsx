"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { saveFicheAction, submitFicheAction } from "@/app/actions/projects";
import { ConflictList, PeriodList } from "@/components/dossier-alerts";
import { computeBudget, formatAmount, type BudgetLineInput } from "@/domain/budget";
import { formatDateLong, formatPeriod, isIsoDate } from "@/domain/dates";
import {
  checkCompleteness,
  completenessWarnings,
  effectiveEndDate,
  fieldApplies,
  fieldLabel,
  FORM_STEPS,
  type FicheData,
  type FicheField,
  type FormStepKey,
  type Missing,
  type Perturbation,
} from "@/domain/fiche";
import {
  ACTION_TYPE_LABELS,
  ACTION_TYPES,
  BUDGET_STATUS_LABELS,
  COMMUNICATION_NEED_LABELS,
  COMMUNICATION_NEEDS,
  FORMATION_LABELS,
  FORMATIONS,
  NATURE_LABELS,
  NATURES,
  ODD,
  type ActionType,
  type BudgetStatus,
} from "@/domain/referentiel";
import type { PeriodAlert } from "@/server/services/periods";
import type { Conflict } from "@/server/services/projects";

export type FicheFormOptions = {
  years: { id: string; label: string }[];
  cycles: { id: string; name: string; levels: { id: string; name: string; classes: { id: string; name: string }[] }[] }[];
  disciplines: Option[];
  axes: Option[];
  objectifsPE: Option[];
  parcours: Option[];
  competences: Option[];
  evenements: Option[];
  salles: Option[];
  currencies: string[];
  teachers: Option[];
  staff: Option[];
};
type Option = { id: string; label: string };

type SaveState = "saved" | "dirty" | "saving" | "error";

const TYPE_HINTS: Record<ActionType, string> = {
  intervention: "Une séance dans l'établissement, avec ou sans intervenant.",
  evenement: "Une action ou un événement organisé dans l'établissement ou à proximité.",
  sortie: "Un déplacement sur une journée, sans nuitée.",
  voyage: "Un séjour de plusieurs jours avec hébergement.",
};

function clock(date: Date): string {
  return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
}

export function FicheForm({
  projectId,
  initial,
  options,
  organizerName,
  organizerId,
  resubmission,
  initialStep,
  initialField,
  initialConflicts,
  initialPeriods,
}: {
  projectId: string;
  initial: FicheData;
  options: FicheFormOptions;
  organizerName: string;
  organizerId: string;
  resubmission: boolean;
  initialStep: FormStepKey;
  initialField: string | null;
  initialConflicts: Conflict[];
  initialPeriods: PeriodAlert[];
}) {
  const router = useRouter();
  const [fiche, setFiche] = useState<FicheData>(initial);
  const [step, setStep] = useState<FormStepKey>(initialStep);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>(initialConflicts);
  const [periods, setPeriods] = useState<PeriodAlert[]>(initialPeriods);
  const [showMissing, setShowMissing] = useState(initialField !== null || initialStep === "recapitulatif");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [backup, setBackup] = useState<{ at: string; fiche: FicheData } | null>(null);
  const [focusField, setFocusField] = useState<string | null>(initialField);

  const latest = useRef(fiche);
  const saving = useRef<Promise<boolean> | null>(null);
  const pending = useRef(false);
  const savedRef = useRef(initial);
  const storageKey = `fiche-non-enregistree:${projectId}`;

  const budget = useMemo(() => computeBudget(fiche.budgetLines, fiche.headcount), [fiche.budgetLines, fiche.headcount]);
  const missing = useMemo(() => checkCompleteness(fiche, budget), [fiche, budget]);
  const warnings = useMemo(() => completenessWarnings(fiche), [fiche]);
  const type = fiche.actionType;

  // ── Enregistrement ─────────────────────────────────────────────────────────
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saving.current) {
      pending.current = true;
      await saving.current;
    }
    pending.current = false;
    const data = latest.current;
    setSaveState("saving");
    const run = (async () => {
      try {
        const result = await saveFicheAction(projectId, data);
        if (!result.ok) throw new Error(result.error);
        savedRef.current = data;
        setConflicts(result.conflicts);
        setPeriods(result.periods);
        setSavedAt(new Date());
        setSaveError(null);
        try {
          window.localStorage.removeItem(storageKey);
        } catch {}
        setSaveState(latest.current === data ? "saved" : "dirty");
        return true;
      } catch (error) {
        // La saisie reste à l'écran et une copie est gardée dans ce navigateur.
        try {
          window.localStorage.setItem(storageKey, JSON.stringify({ at: new Date().toISOString(), fiche: data }));
        } catch {}
        setSaveError(error instanceof Error && error.message ? error.message : "Connexion interrompue.");
        setSaveState("error");
        return false;
      } finally {
        saving.current = null;
      }
    })();
    saving.current = run;
    return run;
  }, [projectId, storageKey]);

  useEffect(() => {
    latest.current = fiche;
    // Rien à enregistrer tant que la saisie est identique au dernier état enregistré.
    if (fiche === savedRef.current) return;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    const timer = window.setTimeout(() => void saveNow(), 1500);
    return () => window.clearTimeout(timer);
  }, [fiche, saveNow]);

  // Copie locale laissée par un enregistrement interrompu.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { at: string; fiche: FicheData };
      if (parsed?.fiche && JSON.stringify(parsed.fiche) !== JSON.stringify(initial)) setBackup(parsed);
      else window.localStorage.removeItem(storageKey);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (saveState === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("etape", step);
    url.searchParams.delete("champ");
    window.history.replaceState(null, "", url);
  }, [step]);

  useEffect(() => {
    if (!focusField) return;
    const element = document.getElementById(`f-${focusField}`);
    if (element) {
      element.scrollIntoView({ block: "center" });
      const target = element.matches("input, textarea, select") ? element : element.querySelector<HTMLElement>("input, textarea, select");
      (target as HTMLElement | null)?.focus();
    }
    setFocusField(null);
  }, [focusField, step]);

  const goTo = (target: FormStepKey, field?: string) => {
    if (target === "recapitulatif") setShowMissing(true);
    setStep(target);
    setFocusField(field ?? null);
    if (!field) window.scrollTo({ top: 0 });
  };

  const submit = async () => {
    setShowMissing(true);
    setSubmitError(null);
    if (missing.length > 0) return;
    setSubmitting(true);
    const saved = await saveNow();
    if (!saved) {
      setSubmitting(false);
      setSubmitError("La fiche n'a pas pu être enregistrée : le dépôt est suspendu. Votre saisie est conservée.");
      return;
    }
    const result = await submitFicheAction(projectId);
    if (result.ok) {
      router.push(`/fiches/${projectId}/validations`);
      router.refresh();
      return;
    }
    setSubmitting(false);
    setSubmitError(result.error);
  };

  // ── Aides de saisie ────────────────────────────────────────────────────────
  const set = <K extends keyof FicheData>(key: K, value: FicheData[K]) => setFiche((f) => ({ ...f, [key]: value }));
  const missingFor = (field: FicheField): Missing | undefined => (showMissing ? missing.find((m) => m.field === field) : undefined);

  const wrap = (field: FicheField, control: ReactNode, opts: { label?: string; hint?: ReactNode; group?: boolean } = {}) => {
    const problem = missingFor(field);
    const label = opts.label ?? fieldLabel(field, type);
    return (
      <div key={field}>
        {opts.group ? (
          <p className="label" id={`l-${field}`}>
            {label}
          </p>
        ) : (
          <label className="label" htmlFor={`f-${field}`}>
            {label}
          </label>
        )}
        {control}
        {opts.hint ? <p className="hint">{opts.hint}</p> : null}
        {problem ? (
          <p className="mt-1 text-sm font-medium text-red-800" id={`e-${field}`}>
            ⚠ {problem.message}
          </p>
        ) : null}
      </div>
    );
  };

  type TextField = { [K in keyof FicheData]: FicheData[K] extends string ? K : never }[keyof FicheData];
  type NullableTextField = "startDate" | "endDate" | "startTime" | "endTime" | "reunionDate";

  const input = (field: TextField, opts: { label?: string; hint?: ReactNode; maxLength?: number } = {}) =>
    wrap(
      field,
      <input id={`f-${field}`} className="input" value={fiche[field]} maxLength={opts.maxLength ?? 500} onChange={(e) => set(field, e.target.value as never)} aria-invalid={missingFor(field) ? true : undefined} />,
      opts,
    );
  const area = (field: TextField, opts: { label?: string; hint?: ReactNode; rows?: number } = {}) =>
    wrap(
      field,
      <textarea id={`f-${field}`} className="input" rows={opts.rows ?? 3} value={fiche[field]} onChange={(e) => set(field, e.target.value as never)} aria-invalid={missingFor(field) ? true : undefined} />,
      opts,
    );
  const dateOrTime = (field: NullableTextField, kind: "date" | "time", opts: { hint?: ReactNode } = {}) =>
    wrap(field, <input id={`f-${field}`} type={kind} className="input" value={fiche[field] ?? ""} onChange={(e) => set(field, e.target.value || null)} aria-invalid={missingFor(field) ? true : undefined} />, opts);
  const checks = (field: "coorganizerIds" | "disciplineIds" | "axisIds" | "peObjectiveIds" | "pathIds" | "competenceIds" | "accompanistIds", choices: Option[], opts: { hint?: ReactNode; empty: string }) =>
    wrap(
      field,
      choices.length === 0 ? (
        <p className="text-sm text-slate-600">{opts.empty}</p>
      ) : (
        <div id={`f-${field}`} role="group" aria-labelledby={`l-${field}`} className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {choices.map((choice) => (
            <label key={choice.id} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={fiche[field].includes(choice.id)}
                onChange={(e) => set(field, e.target.checked ? [...fiche[field], choice.id] : fiche[field].filter((id) => id !== choice.id))}
              />
              {choice.label}
            </label>
          ))}
        </div>
      ),
      { hint: opts.hint, group: true },
    );

  const updateLine = (index: number, patch: Partial<BudgetLineInput>) =>
    set("budgetLines", fiche.budgetLines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const updatePerturbation = (id: string, patch: Partial<Perturbation>) =>
    set("perturbations", fiche.perturbations.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const addPerturbation = () =>
    set("perturbations", [
      ...fiche.perturbations,
      {
        id: crypto.randomUUID(),
        date: fiche.startDate,
        startTime: null,
        endTime: null,
        classId: fiche.classIds.length === 1 ? fiche.classIds[0] : null,
        teacherId: null,
        teacherName: "",
        subject: "",
        needsReplacement: false,
        note: "",
      },
    ]);
  const allClasses = options.cycles.flatMap((c) => c.levels.flatMap((l) => l.classes));
  const numberValue = (raw: string): number | null => {
    if (raw.trim() === "") return null;
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  // ── Rubriques ──────────────────────────────────────────────────────────────
  const sections: Record<FormStepKey, ReactNode> = {
    identification: (
      <div className="space-y-5">
        {input("title", { maxLength: 200 })}
        {wrap(
          "actionType",
          <div id="f-actionType" role="radiogroup" aria-labelledby="l-actionType" className="grid gap-2 sm:grid-cols-2">
            {ACTION_TYPES.map((t) => (
              <label key={t} className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${type === t ? "border-brand bg-white ring-2 ring-brand/30" : "border-slate-300 bg-white"}`}>
                <input type="radio" name="actionType" className="mt-1" checked={type === t} onChange={() => set("actionType", t)} />
                <span>
                  <span className="block font-semibold text-slate-900">{ACTION_TYPE_LABELS[t]}</span>
                  <span className="block text-slate-600">{TYPE_HINTS[t]}</span>
                </span>
              </label>
            ))}
          </div>,
          { group: true, hint: "Le type choisi adapte les questions des rubriques suivantes." },
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {wrap(
            "nature",
            <select id="f-nature" className="input" value={fiche.nature ?? ""} onChange={(e) => set("nature", (e.target.value || null) as FicheData["nature"])}>
              <option value="">À préciser</option>
              {NATURES.map((n) => (
                <option key={n} value={n}>
                  {NATURE_LABELS[n]}
                </option>
              ))}
            </select>,
          )}
          {fiche.nature === "autre" ? input("natureAutre", { label: "Précisez la nature", maxLength: 200 }) : null}
          {wrap(
            "schoolYearId",
            <select id="f-schoolYearId" className="input" value={fiche.schoolYearId ?? ""} onChange={(e) => set("schoolYearId", e.target.value || null)}>
              <option value="">À choisir</option>
              {options.years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>,
          )}
          {wrap(
            "preparation",
            <input
              id="f-preparation"
              type="date"
              className="input"
              value={isIsoDate(fiche.preparation) ? fiche.preparation : ""}
              onChange={(e) => set("preparation", e.target.value)}
            />,
            {
              hint:
                fiche.preparation && !isIsoDate(fiche.preparation)
                  ? `Valeur saisie auparavant : « ${fiche.preparation} ». Choisissez une date pour la remplacer.`
                  : "Jour où vous préparez cette fiche, et non la date de l'action.",
            },
          )}
        </div>
        {wrap(
          "eventId",
          options.evenements.length === 0 ? (
            <p className="text-sm text-slate-600">Aucun événement n&apos;est paramétré pour l&apos;instant : l&apos;administrateur local les saisit en début d&apos;année.</p>
          ) : (
            <select id="f-eventId" className="input" value={fiche.eventId ?? ""} onChange={(e) => set("eventId", e.target.value || null)}>
              <option value="">Aucun : action indépendante</option>
              {options.evenements.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          ),
          { label: "Cette action fait-elle partie d'un événement de l'établissement ?", hint: "Toutes les actions rattachées au même événement sont regroupées dans son programme." },
        )}
        <div>
          <p className="label">Organisateur</p>
          <p className="text-sm text-slate-900">{organizerName}</p>
        </div>
        {checks("coorganizerIds", options.teachers, {
          empty: "Aucun autre enseignant n'est autorisé dans l'établissement.",
          hint: "Les coorganisateurs peuvent modifier la fiche ; comme l'organisateur, ils ne peuvent pas la valider.",
        })}
        {checks("disciplineIds", options.disciplines, { empty: "L'administrateur local n'a pas encore saisi la liste des disciplines." })}
      </div>
    ),
    pourquoi: (
      <div className="space-y-5">
        {area("justification", { hint: "Pourquoi cette action, pour ces élèves, à ce moment de l'année ?" })}
        {checks("axisIds", options.axes, { empty: "L'administrateur local n'a pas encore saisi les axes du projet d'établissement." })}
        {checks("peObjectiveIds", options.objectifsPE, { empty: "L'administrateur local n'a pas encore saisi les objectifs du projet d'établissement." })}
        {area("objectifs", { rows: 4 })}
        {checks("competenceIds", options.competences, { empty: "L'administrateur local n'a pas encore saisi la liste des compétences : précisez-les ci-dessous." })}
        {area("competences", { rows: 2, hint: "Facultatif : pour préciser ou compléter les cases cochées." })}
        {checks("pathIds", options.parcours, { empty: "Aucun parcours éducatif n'est paramétré." })}
        {wrap(
          "odd",
          <div id="f-odd" role="group" aria-labelledby="l-odd" className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {ODD.map((o) => (
              <label key={o.n} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={fiche.odd.includes(o.n)} onChange={(e) => set("odd", e.target.checked ? [...fiche.odd, o.n].sort((a, b) => a - b) : fiche.odd.filter((n) => n !== o.n))} />
                {o.n}. {o.label}
              </label>
            ))}
          </div>,
          { group: true },
        )}
      </div>
    ),
    "pour-qui": (
      <div className="space-y-5">
        {wrap(
          "classIds",
          options.cycles.every((c) => c.levels.every((l) => l.classes.length === 0)) ? (
            <p className="text-sm text-slate-600">Aucune classe n&apos;est paramétrée : décrivez le public dans « Groupes ou précisions ».</p>
          ) : (
            <div id="f-classIds" role="group" aria-labelledby="l-classIds" className="space-y-3">
              {options.cycles.map((cycle) =>
                cycle.levels.some((l) => l.classes.length > 0) ? (
                  <div key={cycle.id}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{cycle.name}</p>
                    {cycle.levels
                      .filter((l) => l.classes.length > 0)
                      .map((level) => (
                        <div key={level.id} className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                          <span className="w-24 font-medium text-slate-700">{level.name}</span>
                          {level.classes.map((c) => (
                            <label key={c.id} className="flex items-center gap-1.5">
                              <input type="checkbox" checked={fiche.classIds.includes(c.id)} onChange={(e) => set("classIds", e.target.checked ? [...fiche.classIds, c.id] : fiche.classIds.filter((id) => id !== c.id))} />
                              {c.name}
                            </label>
                          ))}
                        </div>
                      ))}
                  </div>
                ) : null,
              )}
            </div>
          ),
          { group: true },
        )}
        {area("groupes", { rows: 2, hint: "Par exemple : « élèves de l'option théâtre ». Aucune liste nominative d'élèves n'est demandée." })}
        {wrap(
          "headcount",
          <input id="f-headcount" type="number" min={0} step={1} className="input max-w-40" value={fiche.headcount ?? ""} onChange={(e) => set("headcount", numberValue(e.target.value))} aria-invalid={missingFor("headcount") ? true : undefined} />,
          { hint: "Nombre d'élèves attendu. Il sert au calcul des montants « par élève »." },
        )}
        {checks("accompanistIds", options.staff, { empty: "Aucun autre membre du personnel n'est autorisé dans l'établissement.", hint: "Sert à repérer les chevauchements d'emploi du temps." })}
        {area("accompagnateursExternes", { rows: 2, hint: "Parents ou autres adultes : indiquez le nombre et la qualité, sans données personnelles inutiles." })}
        {area("intervenants", { rows: 2 })}
      </div>
    ),
    quoi: (
      <div className="space-y-5">
        {!type ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Choisissez d&apos;abord le type d&apos;action dans « Identification » : certaines questions en dépendent.
          </p>
        ) : null}
        {area("description", { rows: 4 })}
        {wrap(
          "datePending",
          <label className="flex items-start gap-2 text-sm">
            <input
              id="f-datePending"
              type="checkbox"
              className="mt-1"
              checked={fiche.datePending}
              onChange={(e) =>
                setFiche((f) =>
                  e.target.checked
                    ? { ...f, datePending: true, startDate: null, endDate: null, startTime: null, endTime: null }
                    : { ...f, datePending: false, datePendingNote: "" },
                )
              }
            />
            <span>
              <strong>Date non encore connue</strong> — la fiche est déposée pour une validation de principe ; la date sera saisie puis validée plus
              tard.
            </span>
          </label>,
          { label: "Date de l'action", group: true },
        )}
        {fiche.datePending ? (
          input("datePendingNote", { maxLength: 300, hint: "Par exemple : « courant janvier » ou « semaine de la francophonie »." })
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            {dateOrTime("startDate", "date")}
            {fieldApplies("endDate", type) ? dateOrTime("endDate", "date") : null}
            {dateOrTime("startTime", "time")}
            {dateOrTime("endTime", "time")}
          </div>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {fieldApplies("roomId", type)
            ? wrap(
                "roomId",
                <select id="f-roomId" className="input" value={fiche.roomId ?? ""} onChange={(e) => set("roomId", e.target.value || null)}>
                  <option value="">Aucune</option>
                  {options.salles.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>,
                { hint: "La réservation est signalée en cas de chevauchement avec une autre action." },
              )
            : null}
          {input("location")}
        </div>
        {fieldApplies("transport", type) ? <div className="grid gap-5 sm:grid-cols-2">{[input("transport", { maxLength: 2000 }), input("meetingPoint", { maxLength: 1000 })]}</div> : null}
        {area("programme", { rows: 4, hint: type === "voyage" ? "Vue d'ensemble ; le détail jour par jour se saisit ci-dessous." : "Déroulé prévu." })}
        {fieldApplies("equipe", type) ? area("equipe") : null}
        {fieldApplies("reservations", type) ? area("reservations") : null}
        {fieldApplies("etapes", type) ? area("etapes", { rows: 6, hint: "Une ligne par jour : lieu, activités, trajets." }) : null}
        {fieldApplies("hebergement", type) ? area("hebergement") : null}
        {fieldApplies("documentsAttendus", type) ? area("documentsAttendus", { hint: "Par exemple : autorisation parentale, passeport, fiche sanitaire." }) : null}
        {fieldApplies("reunionParents", type) ? (
          <div className="grid gap-5 sm:grid-cols-2">
            {wrap(
              "reunionParents",
              <select id="f-reunionParents" className="input" value={fiche.reunionParents} onChange={(e) => set("reunionParents", e.target.value as FicheData["reunionParents"])}>
                <option value="">À préciser</option>
                <option value="oui">Oui, une réunion est prévue</option>
                <option value="non">Non</option>
              </select>,
            )}
            {fiche.reunionParents === "oui" ? dateOrTime("reunionDate", "date") : null}
            {fiche.reunionParents === "oui" ? input("reunionSupport", { maxLength: 2000 }) : null}
          </div>
        ) : null}
      </div>
    ),
    moyens: (
      <div className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          {area("materiel", { rows: 2 })}
          {area("informatique", { rows: 2 })}
          {area("locaux", { rows: 2 })}
          {area("besoinsFinanciers", { rows: 2, hint: "En quelques mots ; le chiffrage se fait dans la rubrique « Budget »." })}
          {area("pieces", { rows: 2, hint: "Citez les pièces utiles (devis, programme…). Les fichiers se joignent dans l'onglet « Documents » du dossier." })}
        </div>
        {wrap(
          "communicationNeeds",
          <div id="f-communicationNeeds" role="group" aria-labelledby="l-communicationNeeds" className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {COMMUNICATION_NEEDS.map((need) => (
              <label key={need} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={fiche.communicationNeeds.includes(need)}
                  onChange={(e) => set("communicationNeeds", e.target.checked ? [...fiche.communicationNeeds, need] : fiche.communicationNeeds.filter((n) => n !== need))}
                />
                {COMMUNICATION_NEED_LABELS[need]}
              </label>
            ))}
          </div>,
          { group: true, hint: "Plusieurs choix possibles. Chaque besoin coché devient une tâche proposée dans la liste de contrôle du dossier." },
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {area("communication", { rows: 2, hint: "Facultatif : format, public visé, échéance souhaitée…" })}
          {area("infoInterne", { rows: 2, hint: "Ce que les collègues doivent savoir : repris dans la note d'information au personnel, jamais dans les documents destinés aux familles." })}
        </div>
        {wrap(
          "perturbations",
          <div id="f-perturbations" className="space-y-3">
            {fiche.perturbations.length === 0 ? (
              <p className="text-sm text-slate-600">Aucun cours perturbé n&apos;est signalé.</p>
            ) : null}
            {fiche.perturbations.map((p, i) => (
              <fieldset key={p.id} className="grid gap-2 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-12">
                <legend className="sr-only">Cours perturbé {i + 1}</legend>
                <label className="sm:col-span-3">
                  <span className="label">Date</span>
                  <input type="date" className="input" value={p.date ?? ""} onChange={(e) => updatePerturbation(p.id, { date: e.target.value || null })} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">De</span>
                  <input type="time" className="input" value={p.startTime ?? ""} onChange={(e) => updatePerturbation(p.id, { startTime: e.target.value || null })} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">À</span>
                  <input type="time" className="input" value={p.endTime ?? ""} onChange={(e) => updatePerturbation(p.id, { endTime: e.target.value || null })} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Classe</span>
                  <select className="input" value={p.classId ?? ""} onChange={(e) => updatePerturbation(p.id, { classId: e.target.value || null })}>
                    <option value="">—</option>
                    {allClasses.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-3">
                  <span className="label">Matière</span>
                  <input className="input" value={p.subject} maxLength={200} onChange={(e) => updatePerturbation(p.id, { subject: e.target.value })} />
                </label>
                <label className="sm:col-span-4">
                  <span className="label">Enseignant du cours</span>
                  <select className="input" value={p.teacherId ?? ""} onChange={(e) => updatePerturbation(p.id, { teacherId: e.target.value || null })}>
                    <option value="">Autre personne ou à préciser</option>
                    {[{ id: organizerId, label: organizerName }, ...options.staff].map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                {p.teacherId === null ? (
                  <label className="sm:col-span-4">
                    <span className="label">Nom (si hors liste)</span>
                    <input className="input" value={p.teacherName} maxLength={200} onChange={(e) => updatePerturbation(p.id, { teacherName: e.target.value })} />
                  </label>
                ) : null}
                <label className={p.teacherId === null ? "sm:col-span-4" : "sm:col-span-8"}>
                  <span className="label">Précision</span>
                  <input className="input" value={p.note} maxLength={1000} onChange={(e) => updatePerturbation(p.id, { note: e.target.value })} />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-12">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={p.needsReplacement} onChange={(e) => updatePerturbation(p.id, { needsReplacement: e.target.checked })} />
                    Un remplacement est à prévoir
                  </label>
                  <button type="button" className="btn-ghost text-red-800" onClick={() => set("perturbations", fiche.perturbations.filter((x) => x.id !== p.id))}>
                    Retirer ce cours
                  </button>
                </div>
              </fieldset>
            ))}
            <button type="button" className="btn-secondary" onClick={addPerturbation} disabled={fiche.perturbations.length >= 60}>
              + Ajouter un cours perturbé
            </button>
          </div>,
          {
            group: true,
            hint: "Un cours par ligne : la vie scolaire reçoit cette liste une fois la fiche validée. Un remplacement « à prévoir » n'est jamais annoncé comme confirmé.",
          },
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {area("coursPerturbes", { rows: 2 })}
          {area("remplacements", { rows: 2 })}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          {wrap(
            "formation",
            <select id="f-formation" className="input" value={fiche.formation} onChange={(e) => set("formation", e.target.value as FicheData["formation"])}>
              {FORMATIONS.map((f) => (
                <option key={f} value={f}>
                  {FORMATION_LABELS[f]}
                </option>
              ))}
            </select>,
          )}
          {fiche.formation !== "aucune" ? input("formationDetail", { maxLength: 2000 }) : null}
        </div>
        {area("indicateurs", { hint: "Comment saurez-vous que l'action a atteint ses objectifs ?" })}
        {area("notesInternes", { hint: "Réservées au personnel autorisé : jamais reprises dans les documents destinés aux familles." })}
      </div>
    ),
    budget: (
      <div className="space-y-5">
        {wrap(
          "budgetStatus",
          <div id="f-budgetStatus" role="radiogroup" aria-labelledby="l-budgetStatus" className="grid gap-2 sm:grid-cols-3">
            {(["gratuit", "chiffre", "inconnu"] as BudgetStatus[]).map((s) => (
              <label key={s} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${fiche.budgetStatus === s ? "border-brand bg-white ring-2 ring-brand/30" : "border-slate-300 bg-white"}`}>
                <input type="radio" name="budgetStatus" className="mt-1" checked={fiche.budgetStatus === s} onChange={() => set("budgetStatus", s)} />
                <span className="font-semibold text-slate-900">{BUDGET_STATUS_LABELS[s]}</span>
              </label>
            ))}
          </div>,
          { group: true, label: "Coût de l'action", hint: "Un montant « pas encore connu » n'est jamais traité comme une action gratuite." },
        )}
        {fiche.budgetStatus === "chiffre" ? (
          <div id="f-budgetLines" className="space-y-3">
            {options.currencies.length === 0 ? (
              <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Aucune devise n&apos;est active : l&apos;administrateur local doit en paramétrer une.</p>
            ) : null}
            {fiche.budgetLines.map((line, i) => (
              <fieldset key={i} className="grid gap-2 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-12">
                <legend className="sr-only">Ligne de budget {i + 1}</legend>
                <label className="sm:col-span-4">
                  <span className="label">Libellé</span>
                  <input className="input" value={line.label} maxLength={200} onChange={(e) => updateLine(i, { label: e.target.value })} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Montant</span>
                  <input className="input" type="number" min={0} step="0.01" value={line.amount ?? ""} onChange={(e) => updateLine(i, { amount: numberValue(e.target.value) })} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Devise</span>
                  <select className="input" value={line.currency} onChange={(e) => updateLine(i, { currency: e.target.value })}>
                    {!options.currencies.includes(line.currency) ? <option value={line.currency}>{line.currency || "À choisir"}</option> : null}
                    {options.currencies.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Base</span>
                  <select className="input" value={line.basis} onChange={(e) => updateLine(i, { basis: e.target.value as BudgetLineInput["basis"] })}>
                    <option value="global">Montant global</option>
                    <option value="par_eleve">Par élève</option>
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className="label">À la charge de</span>
                  <select className="input" value={line.payer} onChange={(e) => updateLine(i, { payer: e.target.value as BudgetLineInput["payer"] })}>
                    <option value="etablissement">Établissement</option>
                    <option value="familles">Familles</option>
                  </select>
                </label>
                <div className="sm:col-span-12 sm:text-right">
                  <button type="button" className="btn-danger" onClick={() => set("budgetLines", fiche.budgetLines.filter((_, j) => j !== i))}>
                    Retirer la ligne
                  </button>
                </div>
              </fieldset>
            ))}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => set("budgetLines", [...fiche.budgetLines, { label: "", amount: null, currency: options.currencies[0] ?? "", basis: "global", payer: "etablissement" }])}
            >
              Ajouter une ligne de budget
            </button>
            {missingFor("budgetLines") ? (
              <ul className="text-sm font-medium text-red-800">
                {missing
                  .filter((m) => m.field === "budgetLines")
                  .map((m) => (
                    <li key={m.message}>⚠ {m.message}</li>
                  ))}
              </ul>
            ) : null}
            {budget.incomplete ? (
              <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Un montant « par élève » nécessite l&apos;effectif prévisionnel (rubrique « Pour qui ? ») pour calculer le total.
              </p>
            ) : null}
            {budget.totals.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
                {budget.totals.map((t) => (
                  <dl key={t.currency} className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <dt>Coût total ({t.currency})</dt>
                      <dd>{formatAmount(t.totalCents, t.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Part de l&apos;établissement</dt>
                      <dd>{formatAmount(t.schoolCents, t.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Part des familles</dt>
                      <dd>{formatAmount(t.familiesCents, t.currency)}</dd>
                    </div>
                    {t.familyPerStudentCents > 0 ? (
                      <div className="flex justify-between">
                        <dt>Contribution par élève</dt>
                        <dd>{formatAmount(t.familyPerStudentCents, t.currency)}</dd>
                      </div>
                    ) : null}
                  </dl>
                ))}
              </div>
            ) : null}
            <p className="hint">Totaux calculés automatiquement, devise par devise, sans conversion.</p>
          </div>
        ) : null}
      </div>
    ),
    recapitulatif: (
      <div className="space-y-5">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {[
            ["Intitulé", fiche.title],
            ["Type d'action", type ? ACTION_TYPE_LABELS[type] : ""],
            [
              "Date et horaires",
              fiche.datePending
                ? `Date à confirmer${fiche.datePendingNote.trim() ? ` — période envisagée : ${fiche.datePendingNote.trim()}` : ""}`
                : formatPeriod(fiche.startDate, effectiveEndDate(fiche), fiche.startTime, fiche.endTime),
            ],
            ["Événement", options.evenements.find((ev) => ev.id === fiche.eventId)?.label ?? ""],
            ["Fiche préparée le", isIsoDate(fiche.preparation) ? formatDateLong(fiche.preparation) : fiche.preparation],
            [fieldLabel("location", type), fiche.location],
            ["Effectif prévisionnel", fiche.headcount !== null ? `${fiche.headcount} élèves` : ""],
            ["Budget", fiche.budgetStatus === "chiffre" ? budget.totals.map((t) => formatAmount(t.totalCents, t.currency)).join(" + ") : BUDGET_STATUS_LABELS[fiche.budgetStatus]],
          ].map(([term, value]) => (
            <div key={term}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{term}</dt>
              <dd className="text-slate-900">{value || <span className="text-slate-400">—</span>}</dd>
            </div>
          ))}
        </dl>

        {missing.length > 0 ? (
          <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">
              {missing.length} point{missing.length > 1 ? "s" : ""} à compléter avant le dépôt
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {missing.map((m, i) => (
                <li key={i}>
                  <button type="button" className="link text-left" onClick={() => goTo(m.step, m.field)}>
                    {m.message}
                  </button>{" "}
                  <span className="text-amber-800">({FORM_STEPS.find((s) => s.key === m.step)?.label})</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <strong>✓ La fiche est complète.</strong> Vous pouvez la déposer : le circuit de validation sera déterminé automatiquement selon les
            règles de l&apos;établissement.
          </p>
        )}
        {warnings.map((w) => (
          <p key={w} className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            {w}
          </p>
        ))}
        <PeriodList periods={periods} />
        <ConflictList conflicts={conflicts} />
        {resubmission ? (
          <p className="text-sm text-slate-700">
            Nouveau dépôt : si le type, les dates, le public ou le coût ont changé, le circuit est recalculé et les visas sont redemandés. Sinon, la
            fiche retourne directement à la personne qui a demandé les compléments.
          </p>
        ) : null}
        {submitError ? (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
            <strong>Erreur — </strong>
            {submitError}
          </p>
        ) : null}
        <button type="button" className="btn-primary px-5 py-2.5 text-base" disabled={submitting || missing.length > 0 || periods.some((p) => p.blocking)} onClick={submit}>
          {submitting ? "Dépôt en cours…" : resubmission ? "Redéposer la fiche" : "Déposer la fiche"}
        </button>
        {missing.length > 0 ? <p className="hint">Le dépôt sera possible dès que les points ci-dessus seront complétés. Votre brouillon reste enregistré.</p> : null}
      </div>
    ),
  };

  const index = FORM_STEPS.findIndex((s) => s.key === step);
  const statusText =
    saveState === "saving"
      ? "Enregistrement en cours…"
      : saveState === "dirty"
        ? "Modifications non enregistrées"
        : saveState === "error"
          ? "Enregistrement impossible — votre saisie est conservée"
          : savedAt
            ? `Enregistré à ${clock(savedAt)}`
            : "Toutes les modifications sont enregistrées";

  return (
    <div>
      {backup ? (
        <div role="alert" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Une saisie non enregistrée a été retrouvée dans ce navigateur</p>
          <p>Elle date du {new Date(backup.at).toLocaleString("fr-FR")}. Souhaitez-vous la reprendre ?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setFiche(backup.fiche);
                setBackup(null);
              }}
            >
              Reprendre cette saisie
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                try {
                  window.localStorage.removeItem(storageKey);
                } catch {}
                setBackup(null);
              }}
            >
              L&apos;ignorer
            </button>
          </div>
        </div>
      ) : null}

      <div className="sticky top-0 z-10 mb-5 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 shadow-card backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            role="status"
            aria-live="polite"
            className={`flex items-center gap-2 text-sm font-medium ${saveState === "error" ? "text-red-800" : saveState === "saved" ? "text-emerald-800" : "text-slate-700"}`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-2 w-2 rounded-full ${saveState === "error" ? "bg-red-600" : saveState === "saved" ? "bg-emerald-500" : "animate-pulse bg-amber-400"}`}
            />
            <span>
              {statusText}
              {saveState === "error" && saveError ? ` (${saveError})` : ""}
            </span>
          </p>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:inline">
              Rubrique {index + 1} sur {FORM_STEPS.length}
            </span>
            <button type="button" className="btn-secondary" onClick={() => void saveNow()} disabled={saveState === "saving"}>
              {saveState === "error" ? "Réessayer l'enregistrement" : "Enregistrer"}
            </button>
          </div>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${((index + 1) / FORM_STEPS.length) * 100}%` }} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-4">
        <nav aria-label="Rubriques de la fiche" className="lg:col-span-1">
          <ol className="flex gap-1 overflow-x-auto pb-1 lg:sticky lg:top-24 lg:flex-col lg:gap-0.5 lg:pb-0">
            {FORM_STEPS.map((s, i) => {
              const count = s.key === "recapitulatif" ? 0 : missing.filter((m) => m.step === s.key).length;
              const current = s.key === step;
              return (
                <li key={s.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => goTo(s.key)}
                    aria-current={current ? "step" : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${current ? "bg-white text-slate-900 shadow-card" : "text-slate-600 hover:bg-white/70 hover:text-slate-900"}`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${current ? "bg-brand text-white" : i < index ? "bg-brand-tint text-brand-ink" : "bg-slate-200 text-slate-600"}`}
                    >
                      {i + 1}
                      <span className="sr-only">.</span>
                    </span>
                    <span className="min-w-0 flex-1">{s.label}</span>
                    {showMissing && count > 0 ? (
                      <span className="rounded-full bg-amber-100 px-1.5 text-xs font-bold text-amber-900 ring-1 ring-inset ring-amber-300" title={`${count} point(s) à compléter`}>
                        {count}
                        <span className="sr-only"> à compléter</span>
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="card p-5 sm:p-7 lg:col-span-3" aria-labelledby="titre-rubrique">
          <p className="eyebrow">
            Rubrique {index + 1} sur {FORM_STEPS.length}
          </p>
          <h2 id="titre-rubrique" className="mb-5 mt-1 text-xl font-semibold text-slate-900">
            {FORM_STEPS[index].label}
          </h2>
          {sections[step]}
          <div className="mt-8 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-5">
            {index > 0 ? (
              <button type="button" className="btn-secondary" onClick={() => goTo(FORM_STEPS[index - 1].key)}>
                ← {FORM_STEPS[index - 1].label}
              </button>
            ) : (
              <span />
            )}
            {index < FORM_STEPS.length - 1 ? (
              <button type="button" className="btn-primary" onClick={() => goTo(FORM_STEPS[index + 1].key)}>
                {FORM_STEPS[index + 1].label} →
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
