"use server";

import { revalidatePath } from "next/cache";
import { act, list, numberOrNull, text, type ActionState } from "@/server/action";
import { asActor, type Actor } from "@/server/actor";
import type { Db } from "@/server/db";
import { requireActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { deleteInvitation, inviteMember, updateMember } from "@/server/services/members";
import {
  deleteCurrency,
  deleteRefItem,
  deleteSchoolYear,
  deleteStructure,
  saveClass,
  saveCurrency,
  saveCycle,
  saveLevel,
  saveRefItem,
  saveSchoolYear,
  setLogo,
  type LogoSlot,
  updateSchoolSettings,
} from "@/server/services/referentials";
import { deleteRule, saveRule, type RuleInput } from "@/server/services/workflow-config";
import type { Role } from "@/domain/referentiel";

/** Exécute une modification de paramétrage dans l'établissement actif, puis rafraîchit. */
async function settings(message: string, fn: (db: Db, actor: Actor) => Promise<unknown>): Promise<ActionState> {
  const actor = await requireActor();
  const result = await act(async () => {
    await asActor(actor, (db) => fn(db, actor));
    return message;
  });
  revalidatePath("/", "layout");
  return result;
}

export async function saveSettingsAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Paramètres de l'établissement enregistrés.", (db, actor) =>
    updateSchoolSettings(db, actor, {
      name: text(form, "name"),
      timezone: text(form, "timezone"),
      brandColor: text(form, "brandColor"),
      reminderDelayDays: Math.round(numberOrNull(form, "reminderDelayDays") ?? -1),
      contactEmail: text(form, "contactEmail"),
      contactPhone: text(form, "contactPhone"),
      address: text(form, "address"),
    }),
  );
}

export async function logoAction(_s: ActionState, form: FormData): Promise<ActionState> {
  // Emplacement : logo de l'établissement, ou second logo de l'en-tête des documents.
  const slot: LogoSlot = text(form, "slot") === "partenaire" ? "partenaire" : "principal";
  if (text(form, "remove") === "1") return settings("Logo retiré.", (db, actor) => setLogo(db, actor, null, slot));
  const file = form.get("logo");
  return settings("Logo enregistré.", async (db, actor) => {
    if (!(file instanceof File) || file.size === 0) throw new AppError("invalide", "Choisissez un fichier image.");
    if (file.size > 400 * 1024) throw new AppError("invalide", "Le logo ne doit pas dépasser 300 Ko.");
    await setLogo(db, actor, { data: Buffer.from(await file.arrayBuffer()), mime: file.type }, slot);
  });
}

export async function saveYearAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Année scolaire enregistrée.", (db, actor) =>
    saveSchoolYear(db, actor, {
      id: text(form, "id") || undefined,
      label: text(form, "label"),
      startDate: text(form, "startDate"),
      endDate: text(form, "endDate"),
      isCurrent: text(form, "isCurrent") === "on",
    }),
  );
}

export async function deleteYearAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Année scolaire supprimée.", (db, actor) => deleteSchoolYear(db, actor, text(form, "id")));
}

export async function saveStructureAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const kind = text(form, "kind");
  const id = text(form, "id") || undefined;
  const name = text(form, "name");
  return settings("Enregistré.", (db, actor) => {
    if (kind === "cycle") return saveCycle(db, actor, { id, name });
    if (kind === "level") return saveLevel(db, actor, { id, cycleId: text(form, "parentId"), name });
    if (kind === "class") return saveClass(db, actor, { id, levelId: text(form, "parentId"), name, active: id ? text(form, "active") === "on" : true });
    throw new AppError("invalide", "Élément inconnu.");
  });
}

export async function deleteStructureAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const kind = text(form, "kind");
  return settings("Supprimé.", (db, actor) => {
    if (kind !== "cycle" && kind !== "level" && kind !== "class") throw new AppError("invalide", "Élément inconnu.");
    return deleteStructure(db, actor, kind, text(form, "id"));
  });
}

export async function saveRefItemAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const id = text(form, "id") || undefined;
  return settings("Enregistré.", (db, actor) =>
    saveRefItem(db, actor, {
      id,
      kind: text(form, "kind"),
      label: text(form, "label"),
      description: text(form, "description"),
      active: id ? text(form, "active") === "on" : true,
    }),
  );
}

export async function deleteRefItemAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Supprimé.", (db, actor) => deleteRefItem(db, actor, text(form, "id")));
}

export async function saveCurrencyAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Devise enregistrée.", (db, actor) =>
    saveCurrency(db, actor, { code: text(form, "code"), label: text(form, "label"), active: text(form, "existing") === "1" ? text(form, "active") === "on" : true }),
  );
}

export async function deleteCurrencyAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Devise supprimée.", (db, actor) => deleteCurrency(db, actor, text(form, "code")));
}

export async function inviteMemberAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Personne autorisée. Son accès deviendra effectif à sa première connexion Microsoft 365 avec cette adresse.", (db, actor) =>
    inviteMember(db, actor, {
      email: text(form, "email"),
      displayName: text(form, "displayName"),
      roles: list(form, "roles") as Role[],
      cycleIds: list(form, "cycleIds"),
    }),
  );
}

export async function updateMemberAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Droits mis à jour.", (db, actor) =>
    updateMember(db, actor, text(form, "memberId"), {
      displayName: text(form, "displayName"),
      roles: list(form, "roles") as Role[],
      cycleIds: list(form, "cycleIds"),
      disabled: text(form, "disabled") === "on",
    }),
  );
}

export async function deleteInvitationAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Invitation retirée.", (db, actor) => deleteInvitation(db, actor, text(form, "memberId")));
}

export async function saveRuleAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Règle enregistrée. Elle s'appliquera aux prochains dépôts ; les dossiers en cours conservent leur circuit.", (db, actor) => {
    let input: RuleInput;
    try {
      input = JSON.parse(text(form, "rule")) as RuleInput;
    } catch {
      throw new AppError("invalide", "Saisie invalide.");
    }
    return saveRule(db, actor, input);
  });
}

export async function deleteRuleAction(_s: ActionState, form: FormData): Promise<ActionState> {
  return settings("Règle supprimée.", (db, actor) => deleteRule(db, actor, text(form, "ruleId")));
}
