// Demandes au service communication : contrôle explicite des droits de diffusion.

import { CHANNEL_LABELS, CHANNELS, type Channel } from "./referentiel";

export type RightsState = { filename: string; authorized: boolean; channels: Channel[] };

export function isChannel(value: string): value is Channel {
  return (CHANNELS as readonly string[]).includes(value);
}

/** Canaux valides, sans doublon, dans l'ordre de référence. */
export function normalizeChannels(values: string[]): Channel[] {
  const set = new Set(values.filter(isChannel));
  return CHANNELS.filter((c) => set.has(c));
}

export function channelList(channels: Channel[]): string {
  return channels.map((c) => CHANNEL_LABELS[c]).join(", ");
}

/**
 * Ce qui empêche une publication sur les canaux choisis : un support privé, ou
 * un support dont les droits déclarés ne couvrent pas l'un des canaux.
 */
export function publicationBlockers(channels: Channel[], media: RightsState[]): string[] {
  const blockers: string[] = [];
  for (const m of media) {
    if (!m.authorized) {
      blockers.push(`« ${m.filename} » est privé : ses droits de diffusion n'ont pas été déclarés ou ont été retirés.`);
      continue;
    }
    const missing = channels.filter((c) => !m.channels.includes(c));
    if (missing.length > 0) blockers.push(`« ${m.filename} » n'est pas autorisé pour : ${channelList(missing)}.`);
  }
  return blockers;
}
