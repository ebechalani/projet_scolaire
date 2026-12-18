// Construction de données fictives en passant par les mêmes services que
// l'application (aucune écriture directe en base). Utilisé par le jeu de
// démonstration et par les tests automatisés.

import { deflateSync } from "node:zlib";
import { asActor, type Actor, type Identity } from "../actor";
import { resolveSession, selectActiveSchool, signIn, type VerifiedProfile } from "../auth/identity";
import { inviteMember } from "../services/members";
import { loadReferentials, saveClass, saveCurrency, saveLevel, saveRefItem } from "../services/referentials";
import { approveRequest, submitSchoolRequest } from "../services/schools";
import { loadRules, saveRule } from "../services/workflow-config";
import { createDraft, saveFiche } from "../services/projects";
import { decideStep, getDossier, openStep, submitProject } from "../services/workflow";
import { emptyFiche, type FicheData } from "@/domain/fiche";
import type { Role } from "@/domain/referentiel";

export type Signed = { token: string; identity: Identity; actor: Actor | null };

/** Connexion d'une identité (fictive) : même chemin que le retour de Microsoft. */
export async function signInAs(profile: VerifiedProfile, schoolId?: string): Promise<Signed> {
  const { token } = await signIn(profile);
  if (schoolId) await selectActiveSchool(token, schoolId);
  const session = await resolveSession(token);
  if (!session) throw new Error("Session introuvable après connexion.");
  return { token, identity: session.identity, actor: session.actor };
}

export async function actorOf(profile: VerifiedProfile, schoolId?: string): Promise<Actor> {
  const signed = await signInAs(profile, schoolId);
  if (!signed.actor) throw new Error(`${profile.displayName} n'a aucun établissement actif.`);
  return signed.actor;
}

export type SchoolKit = {
  schoolId: string;
  admin: Actor;
  cycles: Record<string, string>;
  levels: Record<string, string>;
  classes: Record<string, string>;
  items: Record<string, string>;
  yearId: string;
};

export type MemberSpec = { profile: VerifiedProfile; roles: Role[]; cycles?: string[] };

/**
 * Parcours complet : demande d'inscription par le demandeur, approbation par le
 * super-administrateur, puis paramétrage par l'administrateur local.
 */
export async function buildSchool(input: {
  superAdmin: VerifiedProfile;
  requester: VerifiedProfile;
  name: string;
  requesterFunction: string;
  structure: { cycle: string; level: string; classes: string[] }[];
  disciplines: string[];
  axes: string[];
  peObjectives?: string[];
  rooms: string[];
  events?: string[];
  competences?: string[];
  extraCurrencies?: { code: string; label: string }[];
  members: MemberSpec[];
}): Promise<SchoolKit> {
  const requester = await signInAs(input.requester);
  const requestId = await submitSchoolRequest(requester.identity, {
    schoolName: input.name,
    contactEmail: input.requester.email,
    contactPhone: "+961 1 000 000",
    address: "Adresse fictive",
    requesterFunction: input.requesterFunction,
    timezone: "Asia/Beirut",
  });
  const superAdmin = await signInAs(input.superAdmin);
  const schoolId = await approveRequest(superAdmin.identity, requestId);
  const admin = await actorOf(input.requester, schoolId);

  await asActor(admin, async (db) => {
    const base = await loadReferentials(db, admin);
    const cycleIds = Object.fromEntries(base.cycles.map((c) => [c.name, c.id]));
    const seenLevels = new Set<string>();
    for (const entry of input.structure) {
      if (!seenLevels.has(entry.level)) {
        await saveLevel(db, admin, { cycleId: cycleIds[entry.cycle], name: entry.level });
        seenLevels.add(entry.level);
      }
    }
    const withLevels = await loadReferentials(db, admin);
    const levelIds = Object.fromEntries(withLevels.levels.map((l) => [l.name, l.id]));
    for (const entry of input.structure) {
      for (const className of entry.classes) {
        await saveClass(db, admin, { levelId: levelIds[entry.level], name: className });
      }
    }
    for (const label of input.disciplines) await saveRefItem(db, admin, { kind: "discipline", label });
    for (const label of input.axes) await saveRefItem(db, admin, { kind: "axe", label });
    for (const label of input.peObjectives ?? []) await saveRefItem(db, admin, { kind: "objectif_pe", label });
    for (const label of input.rooms) await saveRefItem(db, admin, { kind: "salle", label });
    for (const label of input.events ?? []) await saveRefItem(db, admin, { kind: "evenement", label });
    for (const label of input.competences ?? []) await saveRefItem(db, admin, { kind: "competence", label });
    for (const currency of input.extraCurrencies ?? []) await saveCurrency(db, admin, currency);
  });

  const refs = await asActor(admin, (db) => loadReferentials(db, admin));
  const cycles = Object.fromEntries(refs.cycles.map((c) => [c.name, c.id]));

  await asActor(admin, async (db) => {
    for (const member of input.members) {
      await inviteMember(db, admin, {
        email: member.profile.email,
        displayName: member.profile.displayName,
        roles: member.roles,
        cycleIds: (member.cycles ?? []).map((name) => cycles[name]),
      });
    }
  });
  // Première connexion des membres : l'invitation devient un accès actif.
  for (const member of input.members) await signIn(member.profile);

  return {
    schoolId,
    admin,
    cycles,
    levels: Object.fromEntries(refs.levels.map((l) => [l.name, l.id])),
    classes: Object.fromEntries(refs.classes.map((c) => [c.name, c.id])),
    items: Object.fromEntries(refs.items.map((i) => [`${i.kind}:${i.label}`, i.id])),
    yearId: refs.years.find((y) => y.isCurrent)!.id,
  };
}

/** Règles de démonstration de l'école A (modifiables depuis l'interface). */
export async function installDemoRulesA(kit: SchoolKit): Promise<void> {
  await asActor(kit.admin, async (db) => {
    const existing = await loadRules(db, kit.schoolId);
    if (existing.some((r) => !r.isDefault)) return;
    await saveRule(db, kit.admin, {
      name: "Intervention gratuite — circuit court",
      actionType: "intervention",
      cycleId: null,
      budgetMode: "gratuit",
      criterion: null,
      currency: null,
      amountMin: null,
      amountMax: null,
      steps: [{ role: "direction_cycle", memberId: null, label: "Visa de la direction du cycle" }],
    });
    await saveRule(db, kit.admin, {
      name: "Sortie à partir de 300 USD — trois visas",
      actionType: "sortie",
      cycleId: null,
      budgetMode: "montant",
      criterion: "cout_total",
      currency: "USD",
      amountMin: 300,
      amountMax: null,
      steps: [
        { role: "direction_cycle", memberId: null, label: "Visa de la direction du cycle" },
        { role: "finance", memberId: null, label: "Visa du service financier" },
        { role: "chef_etablissement", memberId: null, label: "Visa de la cheffe d'établissement" },
      ],
    });
  });
}

/** Crée un brouillon et y enregistre la fiche fournie. */
export async function draftFiche(actor: Actor, fiche: Partial<FicheData> & { title: string }): Promise<string> {
  return asActor(actor, async (db) => {
    const id = await createDraft(db, actor, { title: fiche.title, startDate: fiche.startDate ?? null });
    await saveFiche(db, actor, id, { ...emptyFiche(), ...fiche });
    return id;
  });
}

export async function submitAs(actor: Actor, projectId: string): Promise<number> {
  const { versionNo } = await asActor(actor, (db) => submitProject(db, actor, projectId));
  return versionNo;
}

/** Ouvre le dossier puis décide de l'étape en cours, comme le ferait l'interface. */
export async function decideAs(
  actor: Actor,
  projectId: string,
  decision: "valider" | "complements" | "refuser",
  comment = "",
): Promise<void> {
  await asActor(actor, (db) => openStep(db, actor, projectId));
  const dossier = await asActor(actor, (db) => getDossier(db, actor, projectId));
  if (!dossier.current) throw new Error("Aucune étape en attente.");
  await asActor(actor, (db) =>
    decideStep(db, actor, {
      projectId,
      stepId: dossier.current!.step.id,
      versionNo: dossier.project.core.currentVersion,
      decision,
      comment,
    }),
  );
}

/** Fait passer la fiche par toutes les étapes de son circuit, avec les personnes fournies. */
export async function validateFully(validators: Actor[], projectId: string): Promise<void> {
  for (let guard = 0; guard < 6; guard++) {
    const dossier = await asActor(validators[0], (db) => getDossier(db, validators[0], projectId)).catch(() => null);
    let decided = false;
    for (const validator of validators) {
      try {
        await decideAs(validator, projectId, "valider", "Accord.");
        decided = true;
        break;
      } catch {
        // Cette personne n'est pas le destinataire de l'étape en cours : on essaie la suivante.
      }
    }
    if (!decided) {
      if (dossier?.project.core.status === "validee") return;
      break;
    }
  }
  const check = await asActor(validators[0], (db) => getDossier(db, validators[0], projectId)).catch(() => null);
  if (check && check.project.core.status !== "validee") throw new Error("La fiche de démonstration n'a pas pu être validée.");
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * Image PNG fictive (aplat de couleur avec une bande), générée sur place : le
 * jeu de démonstration ne contient aucune photo réelle. `extraChunks` sert aux
 * tests du retrait des métadonnées.
 */
export function demoPng(rgb: [number, number, number], extraChunks: { type: string; data: Buffer }[] = [], size = 96): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // profondeur
  header[9] = 2; // couleurs RVB
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    const band = y > size * 0.62;
    for (let x = 0; x < size; x++) {
      const shade = band ? 0.55 : 1;
      row[1 + x * 3] = Math.round(rgb[0] * shade);
      row[2 + x * 3] = Math.round(rgb[1] * shade);
      row[3 + x * 3] = Math.round(rgb[2] * shade);
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    ...extraChunks.map((c) => pngChunk(c.type, c.data)),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
