"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { acceptProposalAction, proposeTasksAction, type ProposedTasks } from "@/app/actions/tasks";
import type { MemberOption } from "@/components/task-card";
import { ROLE_LABELS, type Role } from "@/domain/referentiel";

type Loaded = Extract<ProposedTasks, { ok: true }>;
type Item = { key: number; title: string; description: string; dueDate: string | null; role: Role | null };

const SOURCE_TITLES = { ia: "Propositions de l'agent IA", regles: "Propositions établies sans IA", modele: "Modèles de l'établissement" } as const;

/**
 * « Proposer les tâches ». Chaque proposition se modifie, s'écarte ou s'accepte
 * une à une ; tant qu'elle n'est pas acceptée, aucune tâche n'existe et aucun
 * collègue n'est prévenu.
 */
export function TaskProposals({
  projectId,
  members,
  hasTemplates,
  autoStart,
}: {
  projectId: string;
  members: (MemberOption & { roles: Role[] })[];
  hasTemplates: boolean;
  autoStart: boolean;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Omit<Loaded, "proposals"> | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState<"agent" | "modeles" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<number | null>(null);
  const [itemError, setItemError] = useState<{ key: number; message: string } | null>(null);
  const [accepted, setAccepted] = useState(0);
  const [acceptingAll, setAcceptingAll] = useState(false);
  const started = useRef(false);
  const list = useRef<HTMLUListElement>(null);

  const propose = async (source: "agent" | "modeles") => {
    setBusy(source);
    setError(null);
    setItemError(null);
    const result = await proposeTasksAction(projectId, source);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { proposals, ...rest } = result;
    setLoaded(rest);
    setAccepted(0);
    setItems(proposals.map((p, i) => ({ key: i, ...p })));
  };

  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void propose("agent");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accept = async (key: number, form: HTMLFormElement) => {
    setAccepting(key);
    setItemError(null);
    const result = await acceptProposalAction(new FormData(form));
    setAccepting(null);
    if (result?.error) {
      setItemError({ key, message: result.error });
      return;
    }
    setItems((list) => list.filter((i) => i.key !== key));
    setAccepted((n) => n + 1);
    router.refresh();
  };

  /** Accepte d'un seul geste toutes les propositions affichées, telles qu'elles ont été relues ou modifiées. */
  const acceptAll = async () => {
    const forms = Array.from(list.current?.querySelectorAll<HTMLFormElement>("form[data-proposition]") ?? []);
    setAcceptingAll(true);
    setItemError(null);
    for (const form of forms) {
      const key = Number(form.dataset.proposition);
      const result = await acceptProposalAction(new FormData(form));
      if (result?.error) {
        setItemError({ key, message: result.error });
        break;
      }
      setItems((current) => current.filter((i) => i.key !== key));
      setAccepted((n) => n + 1);
    }
    setAcceptingAll(false);
    router.refresh();
  };
  const locked = accepting !== null || acceptingAll;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => void propose("agent")} disabled={busy !== null}>
          {busy === "agent" ? "Préparation en cours…" : "Proposer les tâches"}
        </button>
        {hasTemplates ? (
          <button type="button" className="btn-secondary" onClick={() => void propose("modeles")} disabled={busy !== null}>
            {busy === "modeles" ? "Préparation en cours…" : "Reprendre les modèles de l'établissement"}
          </button>
        ) : null}
      </div>
      <p className="hint">
        La liste de contrôle est préparée à partir de ce que la fiche contient (type d&apos;action, transport, matériel, locaux, communication,
        cours perturbés…). Rien n&apos;est créé et aucun collègue n&apos;est prévenu tant que vous n&apos;avez pas accepté les propositions.
      </p>
      {error ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>
          {error}
        </p>
      ) : null}
      {loaded ? (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <p role="status" className={`rounded-md border px-3 py-2 text-sm ${loaded.origin === "ia" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-slate-300 bg-slate-50 text-slate-800"}`}>
            <strong>
              {SOURCE_TITLES[loaded.origin]}
              {loaded.model ? ` (${loaded.model})` : ""}
            </strong>{" "}
            — {loaded.notice}
          </p>
          {items.length === 0 ? (
            <p className="text-sm text-slate-700">
              {accepted > 0 ? "Toutes les propositions ont été traitées." : "Aucune nouvelle proposition : les tâches utiles figurent déjà dans la liste."}
            </p>
          ) : null}
          {items.length > 1 ? (
            <div>
              <button type="button" className="btn-primary" disabled={locked} onClick={() => void acceptAll()}>
                {acceptingAll ? "Création en cours…" : `Tout accepter (${items.length} tâches)`}
              </button>
              <p className="hint">Les tâches sont créées telles qu&apos;affichées ci-dessous ; vous pourrez encore les modifier ensuite.</p>
            </div>
          ) : null}
          <ul className="space-y-3" ref={list}>
            {items.map((item) => (
              <li key={item.key} className="rounded-md border border-dashed border-slate-400 bg-white p-3">
                <form
                  data-proposition={item.key}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void accept(item.key, event.currentTarget);
                  }}
                  className="space-y-3"
                >
                  <input type="hidden" name="projectId" value={projectId} />
                  <input type="hidden" name="origin" value={loaded.origin} />
                  <input type="hidden" name="suggestedRole" value={item.role ?? ""} />
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Proposition — non enregistrée</p>
                  <div className="grid gap-3 sm:grid-cols-6">
                    <label className="sm:col-span-6">
                      <span className="label">Intitulé</span>
                      <input name="title" className="input" required minLength={3} maxLength={200} defaultValue={item.title} />
                    </label>
                    <label className="sm:col-span-6">
                      <span className="label">Précisions</span>
                      <textarea name="description" className="input" rows={2} maxLength={2000} defaultValue={item.description} />
                    </label>
                    <label className="sm:col-span-6">
                      <span className="label">Responsable</span>
                      <select name="assigneeId" className="input" defaultValue="">
                        <option value="">À désigner plus tard</option>
                        {[...members]
                          .sort((a, b) => Number(item.role !== null && b.roles.includes(item.role)) - Number(item.role !== null && a.roles.includes(item.role)))
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                      </select>
                      {item.role ? <span className="hint block">Rôle suggéré : {ROLE_LABELS[item.role]}. À vous de choisir la personne.</span> : null}
                    </label>
                    <label className="sm:col-span-3">
                      <span className="label">Échéance</span>
                      <input type="date" name="dueDate" className="input" defaultValue={item.dueDate ?? ""} />
                    </label>
                    <label className="sm:col-span-3">
                      <span className="label">Validateur (si nécessaire)</span>
                      <select name="validatorId" className="input" defaultValue="">
                        <option value="">Aucun</option>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {itemError?.key === item.key ? (
                    <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
                      <strong>Erreur — </strong>
                      {itemError.message}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={items.length > 1 ? "btn-secondary" : "btn-primary"} disabled={locked}>
                      {accepting === item.key ? "Création…" : "Accepter cette tâche"}
                    </button>
                    <button type="button" className="btn-secondary" disabled={locked} onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}>
                      Écarter
                    </button>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
