// Événements de l'établissement : liste paramétrée par l'administrateur local
// (« Paramètres → Listes de référence »), actions rattachées et programme.
// Toute lecture se limite aux informations déjà visibles au calendrier.

import type { Actor } from "../actor";
import { generateEventProgramme, type AiProvider, type GeneratedDocument } from "../ai";
import type { Db } from "../db";
import { introuvable } from "../errors";
import { listEventActions, type EventAction } from "./projects";
import { eventProgrammePayload, eventRange, renderEventProgramme, type ProgrammeAction } from "@/domain/evenements";
import { ACTION_TYPE_LABELS } from "@/domain/referentiel";

export type SchoolEvent = { id: string; label: string; description: string | null; active: boolean };

export type EventSummary = SchoolEvent & {
  /** Actions que la personne peut voir au calendrier. */
  actionCount: number;
  pendingCount: number;
  from: string | null;
  to: string | null;
};

async function loadEvents(db: Db, actor: Actor, id?: string): Promise<SchoolEvent[]> {
  return db.query<SchoolEvent>(
    `select id, label, description, active from ref_items
      where school_id = $1 and kind = 'evenement' and ($2::uuid is null or id = $2::uuid)
      order by sort, label`,
    [actor.schoolId, id ?? null],
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Événements de l'établissement : les actifs, et ceux qui regroupent encore des actions. */
export async function listEvents(db: Db, actor: Actor): Promise<EventSummary[]> {
  const events = await loadEvents(db, actor);
  const actions = await listEventActions(db, actor);
  return events
    .map((event): EventSummary => {
      const own = actions.filter((a) => a.eventId === event.id);
      const range = eventRange(own);
      return { ...event, actionCount: own.length, pendingCount: own.filter((a) => a.startDate === null).length, from: range?.from ?? null, to: range?.to ?? null };
    })
    .filter((event) => event.active || event.actionCount > 0);
}

export async function getEvent(db: Db, actor: Actor, eventId: string): Promise<{ event: SchoolEvent; actions: EventAction[] }> {
  const event = UUID.test(eventId) ? (await loadEvents(db, actor, eventId))[0] : undefined;
  if (!event) throw introuvable("Événement introuvable.");
  return { event, actions: await listEventActions(db, actor, event.id) };
}

export function toProgrammeAction(a: EventAction): ProgrammeAction {
  return {
    title: a.title,
    typeLabel: a.actionType ? ACTION_TYPE_LABELS[a.actionType] : "",
    startDate: a.startDate,
    endDate: a.endDate,
    startTime: a.startTime,
    endTime: a.endTime,
    classNames: a.classNames,
    location: a.location,
    pendingNote: a.pendingNote,
    confirmed: a.kind === "confirme",
  };
}

/**
 * « Rédiger le programme » : une proposition, jamais enregistrée ni diffusée.
 * Les brouillons, visibles de leur seule équipe, n'y figurent pas.
 */
export async function prepareEventProgramme(db: Db, actor: Actor, eventId: string, provider?: AiProvider | null): Promise<GeneratedDocument & { title: string }> {
  const { event, actions } = await getEvent(db, actor, eventId);
  const items = actions.filter((a) => a.kind !== "brouillon").map(toProgrammeAction);
  const template = renderEventProgramme(event.label, actor.school.name, items);
  const title = `Programme — ${event.label}`;
  if (items.length === 0) return { title, content: template, origin: "gabarit", model: null, notice: "Aucune action déposée n'est rattachée à cet événement." };
  const payload = eventProgrammePayload(event.label, actor.school.name, items);
  const result = provider === undefined ? await generateEventProgramme(payload, template) : await generateEventProgramme(payload, template, provider);
  return { title, ...result };
}
