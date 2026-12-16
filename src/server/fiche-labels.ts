// Libellés nécessaires à l'affichage d'une fiche (établissement actif uniquement).

import type { Actor } from "./actor";
import type { Db } from "./db";
import { listDirectory } from "./services/members";
import { loadReferentials, type Referentials } from "./services/referentials";

export async function loadFicheContext(db: Db, actor: Actor): Promise<{ refs: Referentials; directory: Awaited<ReturnType<typeof listDirectory>>; names: Record<string, string> }> {
  const refs = await loadReferentials(db, actor);
  const directory = await listDirectory(db, actor);
  const names: Record<string, string> = {};
  for (const y of refs.years) names[y.id] = y.label;
  for (const c of refs.classes) names[c.id] = c.name;
  for (const i of refs.items) names[i.id] = i.label;
  for (const m of directory) names[m.id] = m.displayName;
  return { refs, directory, names };
}
