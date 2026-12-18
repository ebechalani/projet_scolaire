// Documents du dossier : préparation (IA ou gabarit), rédaction, versions,
// reformulation d'une sélection et vérification par rapport à la fiche.

import type { Actor } from "../actor";
import type { Db } from "../db";
import { introuvable, invalide, refuse } from "../errors";
import { generateDocument, REWRITE_MODES, rewriteSelection, type AiProvider, type GeneratedDocument, type RewriteMode } from "../ai";
import { loadVisibleProject, logEvent, type LoadedProject } from "./projects";
import { buildCirculaireFacts } from "@/domain/circulaire";
import { formatDateLong } from "@/domain/dates";
import { fieldApplies } from "@/domain/fiche";
import { formatPerturbation } from "@/domain/fiche-lecture";
import { defaultDocumentTitle, documentFingerprint, type DocumentFacts } from "@/domain/redaction";
import { DOCUMENT_KINDS, DOCUMENT_KIND_LABELS, type DocumentKind } from "@/domain/referentiel";
import { verifyDocument, type Finding, type VerificationFacts } from "@/domain/verification";

export type DocumentItem = {
  id: string;
  kind: DocumentKind;
  title: string;
  content: string;
  origin: "ia" | "gabarit" | "manuel";
  aiModel: string | null;
  status: "brouillon" | "finalise";
  versionNo: number;
  /** Vrai si la fiche a changé depuis la rédaction : le document est « À revérifier ». */
  needsReview: boolean;
  /** Écarts relevés entre le texte et la fiche (contrôles déterministes). */
  findings: Finding[];
  createdByName: string;
  updatedAt: Date;
};

async function facts(db: Db, actor: Actor, project: LoadedProject): Promise<DocumentFacts> {
  const f = project.fiche;
  const room = f.roomId
    ? await db.maybeOne<{ label: string }>("select label from ref_items where id = $1", [f.roomId])
    : null;
  const memberIds = [...f.accompanistIds, ...f.perturbations.flatMap((p) => (p.teacherId ? [p.teacherId] : []))];
  const classIds = f.perturbations.flatMap((p) => (p.classId ? [p.classId] : []));
  const names: Record<string, string> = {};
  for (const m of await db.query<{ id: string; display_name: string }>(
    "select id, display_name from memberships where school_id = $1 and id = any($2)",
    [actor.schoolId, memberIds],
  )) names[m.id] = m.display_name;
  for (const c of await db.query<{ id: string; name: string }>("select id, name from classes where school_id = $1 and id = any($2)", [
    actor.schoolId,
    classIds,
  ])) names[c.id] = c.name;

  const base = buildCirculaireFacts({
    schoolName: actor.school.name,
    fiche: f,
    budget: project.budget,
    classNames: project.classNames,
    roomLabel: room?.label ?? null,
    organizerName: project.core.organizerName,
  });
  const accompagnateurs = [...f.accompanistIds.map((id) => names[id]).filter(Boolean)];
  if (f.accompagnateursExternes.trim()) accompagnateurs.push(f.accompagnateursExternes.trim());
  return {
    ...base,
    etapes: fieldApplies("etapes", f.actionType) ? f.etapes.trim() : null,
    reunion:
      fieldApplies("reunionParents", f.actionType) && f.reunionParents === "oui"
        ? `${f.reunionDate ? `le ${formatDateLong(f.reunionDate)}` : "date à préciser"}${f.reunionSupport.trim() ? ` — ${f.reunionSupport.trim()}` : ""}`
        : null,
    staff: {
      accompagnateurs,
      intervenants: f.intervenants.trim(),
      perturbations: f.perturbations.map((p) => formatPerturbation(p, names)),
      coursPerturbes: f.coursPerturbes.trim(),
      remplacements: f.remplacements.trim(),
      materiel: f.materiel.trim(),
      locaux: f.locaux.trim(),
      infoInterne: f.infoInterne.trim(),
    },
  };
}

async function verificationFacts(db: Db, actor: Actor, project: LoadedProject, data: DocumentFacts): Promise<VerificationFacts> {
  const f = project.fiche;
  const classes = await db.query<{ id: string; name: string }>("select id, name from classes where school_id = $1", [actor.schoolId]);
  const disrupted = new Set(f.perturbations.flatMap((p) => (p.classId ? [p.classId] : [])));
  const currencies = await db.query<{ code: string }>("select code from currencies where school_id = $1", [actor.schoolId]);
  const room = f.roomId
    ? await db.maybeOne<{ label: string }>("select label from ref_items where id = $1", [f.roomId])
    : null;
  return {
    startDate: data.startDate,
    endDate: data.endDate,
    extraDates: fieldApplies("reunionDate", f.actionType) && f.reunionDate ? [f.reunionDate] : [],
    startTime: data.startTime,
    endTime: data.endTime,
    classNames: project.classNames,
    otherClassNames: classes.map((c) => c.name),
    disruptedClassNames: classes.filter((c) => disrupted.has(c.id)).map((c) => c.name),
    places: [room?.label ?? "", f.location].filter((p) => p.trim() !== ""),
    meetingPoint: data.meetingPoint,
    budgetStatus: f.budgetStatus,
    budget: project.budget,
    familyContribution: data.familyContribution,
    currencies: currencies.map((c) => c.code),
  };
}

/** Informations utiles affichées à côté de l'éditeur (jamais de notes internes). */
export async function getDocumentFacts(db: Db, actor: Actor, projectId: string): Promise<DocumentFacts> {
  const { project } = await loadVisibleProject(db, actor, projectId);
  return facts(db, actor, project);
}

function assertKind(kind: string): asserts kind is DocumentKind {
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) throw invalide("Type de document inconnu.");
}

/**
 * « Préparer un document » : propose un texte modifiable. Rien n'est
 * enregistré tant que l'utilisateur n'a pas donné son accord.
 */
export async function prepareDocument(
  db: Db,
  actor: Actor,
  projectId: string,
  kind: string,
  provider?: AiProvider | null,
): Promise<GeneratedDocument & { title: string; kind: DocumentKind }> {
  assertKind(kind);
  const { project, access } = await loadVisibleProject(db, actor, projectId);
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut préparer un document.");
  const data = await facts(db, actor, project);
  const generated = provider === undefined ? await generateDocument(kind, data) : await generateDocument(kind, data, provider);
  return { ...generated, kind, title: defaultDocumentTitle(kind, project.core.title) };
}

export function prepareCirculaire(db: Db, actor: Actor, projectId: string, provider?: AiProvider | null) {
  return prepareDocument(db, actor, projectId, "circulaire", provider);
}

/**
 * Reformule une sélection du document en cours de rédaction. Seul le passage
 * sélectionné est transmis au fournisseur ; le résultat reste une proposition.
 */
export async function rewriteDocumentSelection(
  db: Db,
  actor: Actor,
  projectId: string,
  selection: string,
  mode: string,
  provider?: AiProvider | null,
): Promise<{ text: string; model: string }> {
  const { access } = await loadVisibleProject(db, actor, projectId);
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut modifier les documents.");
  if (!(REWRITE_MODES as readonly string[]).includes(mode)) throw invalide("Mode de reformulation inconnu.");
  const text = selection.trim();
  if (text.length < 10) throw invalide("Sélectionnez d'abord un passage d'au moins quelques mots.");
  if (text.length > 4000) throw invalide("Le passage sélectionné est trop long : reformulez-le par parties.");
  const result = provider === undefined ? await rewriteSelection(text, mode as RewriteMode) : await rewriteSelection(text, mode as RewriteMode, provider);
  if (!result) throw invalide("La reformulation nécessite un fournisseur d'IA, qui n'est pas configuré sur ce serveur.");
  return result;
}

export async function listDocuments(db: Db, actor: Actor, projectId: string): Promise<DocumentItem[]> {
  const { project } = await loadVisibleProject(db, actor, projectId);
  const data = await facts(db, actor, project);
  const rows = await db.query<{
    id: string;
    kind: DocumentKind;
    title: string;
    content: string;
    origin: DocumentItem["origin"];
    ai_model: string | null;
    status: DocumentItem["status"];
    version_no: number;
    source_fingerprint: string | null;
    created_by_name: string;
    updated_at: Date;
  }>(
    `select d.id, d.kind, d.title, d.content, d.origin, d.ai_model, d.status, d.version_no,
            d.source_fingerprint, m.display_name as created_by_name, d.updated_at
       from documents d join memberships m on m.id = d.created_by
      where d.project_id = $1 order by d.created_at`,
    [projectId],
  );
  const verification = rows.length > 0 ? await verificationFacts(db, actor, project, data) : null;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    content: r.content,
    origin: r.origin,
    aiModel: r.ai_model,
    status: r.status,
    versionNo: r.version_no,
    needsReview: r.source_fingerprint !== null && r.source_fingerprint !== documentFingerprint(r.kind, data),
    findings: verification ? verifyDocument(r.content, verification, r.kind) : [],
    createdByName: r.created_by_name,
    updatedAt: r.updated_at,
  }));
}

export async function getDocument(db: Db, actor: Actor, projectId: string, documentId: string): Promise<DocumentItem> {
  const documents = await listDocuments(db, actor, projectId);
  const document = documents.find((d) => d.id === documentId);
  if (!document) throw introuvable("Document introuvable.");
  return document;
}

/**
 * Intègre un document au dossier ou enregistre une nouvelle version.
 * Enregistrer vaut relecture : l'empreinte de la fiche est remise à jour.
 */
export async function saveDocument(
  db: Db,
  actor: Actor,
  input: {
    projectId: string;
    documentId?: string | null;
    kind: string;
    title: string;
    content: string;
    origin: "ia" | "gabarit" | "manuel";
    aiModel?: string | null;
  },
): Promise<string> {
  const { project, access } = await loadVisibleProject(db, actor, input.projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut modifier les documents.");
  assertKind(input.kind);
  const title = input.title.trim().slice(0, 200) || DOCUMENT_KIND_LABELS[input.kind];
  const content = input.content.replace(/\r\n/g, "\n").trim();
  if (content.length < 10) throw invalide("Le document est vide.");
  if (content.length > 50_000) throw invalide("Le document est trop long.");
  let fingerprint = documentFingerprint(input.kind, await facts(db, actor, project));

  if (input.documentId) {
    const current = await db.maybeOne<{ version_no: number; content: string; kind: DocumentKind }>(
      "select version_no, content, kind from documents where school_id = $1 and project_id = $2 and id = $3 for update",
      [actor.schoolId, input.projectId, input.documentId],
    );
    if (!current) throw introuvable("Document introuvable.");
    if (current.kind !== input.kind) fingerprint = documentFingerprint(current.kind, await facts(db, actor, project));
    const changed = current.content !== content;
    const versionNo = changed ? current.version_no + 1 : current.version_no;
    await db.query(
      `update documents
          set title = $2, content = $3, version_no = $4, source_fingerprint = $5,
              origin = case when $6 then 'manuel' else origin end,
              updated_by = $7, updated_at = now()
        where id = $1`,
      [input.documentId, title, content, versionNo, fingerprint, changed, actor.memberId],
    );
    if (changed) {
      await db.query(
        `insert into document_versions (school_id, document_id, version_no, content, origin, created_by)
         values ($1, $2, $3, $4, 'manuel', $5)`,
        [actor.schoolId, input.documentId, versionNo, content, actor.memberId],
      );
    }
    return input.documentId;
  }

  const row = await db.one<{ id: string }>(
    `insert into documents (school_id, project_id, kind, title, content, origin, ai_model, source_fingerprint, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning id`,
    [actor.schoolId, input.projectId, input.kind, title, content, input.origin, input.aiModel ?? null, fingerprint, actor.memberId],
  );
  await db.query(
    `insert into document_versions (school_id, document_id, version_no, content, origin, created_by)
     values ($1, $2, 1, $3, $4, $5)`,
    [actor.schoolId, row.id, content, input.origin, actor.memberId],
  );
  await logEvent(db, actor, input.projectId, {
    kind: "document",
    message: `Document ajouté au dossier : ${title}${input.origin === "gabarit" ? " (généré sans IA)" : input.origin === "ia" ? " (proposé par l'agent IA, relu)" : ""}.`,
  });
  return row.id;
}

export async function deleteDocument(db: Db, actor: Actor, projectId: string, documentId: string): Promise<void> {
  const { access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut supprimer un document.");
  await db.query("delete from documents where school_id = $1 and project_id = $2 and id = $3", [
    actor.schoolId,
    projectId,
    documentId,
  ]);
}

/** Marque un document comme finalisé (ou le repasse en projet). */
export async function setDocumentStatus(
  db: Db,
  actor: Actor,
  projectId: string,
  documentId: string,
  status: "brouillon" | "finalise",
): Promise<void> {
  const { access } = await loadVisibleProject(db, actor, projectId, { lock: true });
  if (!access.isTeam) throw refuse("Seule l'équipe du projet peut modifier les documents.");
  const rows = await db.query(
    `update documents set status = $4, updated_by = $5, updated_at = now()
      where school_id = $1 and project_id = $2 and id = $3 returning title`,
    [actor.schoolId, projectId, documentId, status, actor.memberId],
  );
  if (rows.length === 0) throw introuvable("Document introuvable.");
}
