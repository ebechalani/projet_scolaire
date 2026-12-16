// Inscription des établissements et gestion par le super-administrateur.

import { z } from "zod";
import { platformContext, userContext, type Identity } from "../actor";
import { withDb, type Db } from "../db";
import { conflit, introuvable, invalide } from "../errors";
import { isValidTimezone } from "@/domain/referentiel";

export type RequestStatus = "en_attente" | "complement_demande" | "approuvee" | "refusee";

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  en_attente: "En attente d'examen",
  complement_demande: "Complément demandé",
  approuvee: "Approuvée",
  refusee: "Refusée",
};

export type SchoolRequest = {
  id: string;
  schoolName: string;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  requesterFunction: string;
  timezone: string;
  status: RequestStatus;
  decisionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  requesterName: string;
  requesterEmail: string;
  msTenantId: string;
  /** Autres établissements déjà rattachés à la même organisation Microsoft. */
  sameTenantSchools?: string[];
};

export type RequestEvent = {
  id: string;
  kind: "depot" | "complement_demande" | "reponse" | "approbation" | "refus";
  message: string | null;
  actorName: string;
  createdAt: Date;
};

export const REQUEST_EVENT_LABELS: Record<RequestEvent["kind"], string> = {
  depot: "Demande déposée",
  complement_demande: "Complément demandé",
  reponse: "Réponse du demandeur",
  approbation: "Demande approuvée",
  refus: "Demande refusée",
};

const requestSchema = z.object({
  schoolName: z.string().trim().min(2, "Indiquez le nom de l'établissement.").max(200),
  contactEmail: z.string().trim().toLowerCase().pipe(z.email("Adresse e-mail professionnelle invalide.")),
  contactPhone: z.string().trim().max(50).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  requesterFunction: z.string().trim().min(2, "Indiquez votre fonction.").max(200),
  timezone: z.string().refine(isValidTimezone, "Fuseau horaire inconnu."),
});
export type SchoolRequestInput = z.input<typeof requestSchema>;

const REQUEST_COLUMNS = `
  r.id, r.school_name, r.contact_email, r.contact_phone, r.address, r.requester_function,
  r.timezone, r.status, r.decision_reason, r.created_at, r.updated_at, r.ms_tenant_id,
  u.display_name as requester_name, u.email as requester_email`;

type RequestRow = {
  id: string;
  school_name: string;
  contact_email: string;
  contact_phone: string | null;
  address: string | null;
  requester_function: string;
  timezone: string;
  status: RequestStatus;
  decision_reason: string | null;
  created_at: Date;
  updated_at: Date;
  ms_tenant_id: string;
  requester_name: string;
  requester_email: string;
};

function mapRequest(r: RequestRow): SchoolRequest {
  return {
    id: r.id,
    schoolName: r.school_name,
    contactEmail: r.contact_email,
    contactPhone: r.contact_phone,
    address: r.address,
    requesterFunction: r.requester_function,
    timezone: r.timezone,
    status: r.status,
    decisionReason: r.decision_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    requesterName: r.requester_name,
    requesterEmail: r.requester_email,
    msTenantId: r.ms_tenant_id,
  };
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Saisie invalide.";
}

// ── Côté demandeur ───────────────────────────────────────────────────────────

export async function submitSchoolRequest(identity: Identity, input: SchoolRequestInput): Promise<string> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw invalide(firstIssue(parsed.error));
  const data = parsed.data;
  return withDb(userContext(identity), async (db) => {
    const open = await db.maybeOne(
      `select id from school_requests
        where requester_user_id = $1 and status in ('en_attente', 'complement_demande')`,
      [identity.userId],
    );
    if (open) throw conflit("Vous avez déjà une demande d'inscription en cours d'examen.");
    const row = await db.one<{ id: string }>(
      `insert into school_requests
         (requester_user_id, ms_tenant_id, school_name, contact_email, contact_phone, address,
          requester_function, timezone)
       values ($1, $2, $3, $4, nullif($5, ''), nullif($6, ''), $7, $8)
       returning id`,
      [
        identity.userId,
        identity.msTenantId,
        data.schoolName,
        data.contactEmail,
        data.contactPhone,
        data.address,
        data.requesterFunction,
        data.timezone,
      ],
    );
    await db.query(
      "insert into school_request_events (request_id, actor_user_id, kind) values ($1, $2, 'depot')",
      [row.id, identity.userId],
    );
    return row.id;
  });
}

export async function listMyRequests(identity: Identity): Promise<(SchoolRequest & { events: RequestEvent[] })[]> {
  return withDb(userContext(identity), async (db) => {
    const rows = await db.query<RequestRow>(
      `select ${REQUEST_COLUMNS}
         from school_requests r join users u on u.id = r.requester_user_id
        where r.requester_user_id = $1
        order by r.created_at desc`,
      [identity.userId],
    );
    const result = [];
    for (const row of rows) {
      result.push({ ...mapRequest(row), events: await loadEvents(db, row.id, identity.userId) });
    }
    return result;
  });
}

/** Réponse du demandeur à une demande de complément : la demande repasse en attente. */
export async function replyToComplement(identity: Identity, requestId: string, message: string): Promise<void> {
  const text = message.trim();
  if (text.length < 2) throw invalide("Rédigez votre réponse.");
  await withDb(userContext(identity), async (db) => {
    const row = await db.maybeOne<{ status: RequestStatus }>(
      "select status from school_requests where id = $1 and requester_user_id = $2 for update",
      [requestId, identity.userId],
    );
    if (!row) throw introuvable("Demande introuvable.");
    if (row.status !== "complement_demande") throw conflit("Aucun complément n'est attendu pour cette demande.");
    await db.query("update school_requests set status = 'en_attente', updated_at = now() where id = $1", [requestId]);
    await db.query(
      "insert into school_request_events (request_id, actor_user_id, kind, message) values ($1, $2, 'reponse', $3)",
      [requestId, identity.userId, text.slice(0, 4000)],
    );
  });
}

async function loadEvents(db: Db, requestId: string, selfUserId: string): Promise<RequestEvent[]> {
  const rows = await db.query<{
    id: string;
    kind: RequestEvent["kind"];
    message: string | null;
    actor_user_id: string;
    actor_name: string | null;
    created_at: Date;
  }>(
    `select e.id, e.kind, e.message, e.actor_user_id, e.created_at,
            (select u.display_name from users u where u.id = e.actor_user_id) as actor_name
       from school_request_events e
      where e.request_id = $1
      order by e.created_at`,
    [requestId],
  );
  return rows.map((e) => ({
    id: e.id,
    kind: e.kind,
    message: e.message,
    // Le demandeur ne voit pas l'identité des super-administrateurs.
    actorName: e.actor_name ?? (e.actor_user_id === selfUserId ? "Vous" : "Administration de la plateforme"),
    createdAt: e.created_at,
  }));
}

// ── Côté super-administrateur ────────────────────────────────────────────────

export async function listRequests(identity: Identity): Promise<SchoolRequest[]> {
  return withDb(platformContext(identity), async (db) => {
    const rows = await db.query<RequestRow>(
      `select ${REQUEST_COLUMNS}
         from school_requests r join users u on u.id = r.requester_user_id
        order by (r.status in ('en_attente', 'complement_demande')) desc, r.updated_at desc`,
    );
    return rows.map(mapRequest);
  });
}

export async function getRequest(
  identity: Identity,
  requestId: string,
): Promise<SchoolRequest & { events: RequestEvent[] }> {
  return withDb(platformContext(identity), async (db) => {
    const row = await db.maybeOne<RequestRow>(
      `select ${REQUEST_COLUMNS}
         from school_requests r join users u on u.id = r.requester_user_id
        where r.id = $1`,
      [requestId],
    );
    if (!row) throw introuvable("Demande introuvable.");
    const same = await db.query<{ name: string }>(
      "select name from schools where ms_tenant_id = $1 order by name",
      [row.ms_tenant_id],
    );
    return {
      ...mapRequest(row),
      sameTenantSchools: same.map((s) => s.name),
      events: await loadEvents(db, requestId, identity.userId),
    };
  });
}

export async function requestComplement(identity: Identity, requestId: string, message: string): Promise<void> {
  const text = message.trim();
  if (text.length < 5) throw invalide("Précisez le complément attendu.");
  await withDb(platformContext(identity), async (db) => {
    const row = await db.maybeOne<{ status: RequestStatus }>(
      "select status from school_requests where id = $1 for update",
      [requestId],
    );
    if (!row) throw introuvable("Demande introuvable.");
    if (row.status !== "en_attente") throw conflit("Cette demande n'est plus en attente d'examen.");
    await db.query(
      `update school_requests set status = 'complement_demande', decision_reason = $2, updated_at = now()
        where id = $1`,
      [requestId, text.slice(0, 4000)],
    );
    await db.query(
      `insert into school_request_events (request_id, actor_user_id, kind, message)
       values ($1, $2, 'complement_demande', $3)`,
      [requestId, identity.userId, text.slice(0, 4000)],
    );
  });
}

export async function rejectRequest(identity: Identity, requestId: string, reason: string): Promise<void> {
  const text = reason.trim();
  if (text.length < 5) throw invalide("Le refus doit être motivé.");
  await withDb(platformContext(identity), async (db) => {
    const row = await db.maybeOne<{ status: RequestStatus }>(
      "select status from school_requests where id = $1 for update",
      [requestId],
    );
    if (!row) throw introuvable("Demande introuvable.");
    if (row.status !== "en_attente" && row.status !== "complement_demande") {
      throw conflit("Cette demande a déjà été traitée.");
    }
    await db.query(
      `update school_requests
          set status = 'refusee', decision_reason = $2, decided_by = $3, decided_at = now(), updated_at = now()
        where id = $1`,
      [requestId, text.slice(0, 4000), identity.userId],
    );
    await db.query(
      "insert into school_request_events (request_id, actor_user_id, kind, message) values ($1, $2, 'refus', $3)",
      [requestId, identity.userId, text.slice(0, 4000)],
    );
    await db.query(
      `insert into audit_log (actor_user_id, action, target_type, target_id)
       values ($1, 'etablissement.demande_refusee', 'school_request', $2)`,
      [identity.userId, requestId],
    );
  });
}

/**
 * Approuve une demande : crée l'espace de l'établissement et nomme le demandeur
 * administrateur local. Opération idempotente : rejouée, elle renvoie
 * l'établissement existant sans rien créer.
 */
export async function approveRequest(identity: Identity, requestId: string): Promise<string> {
  return withDb(platformContext(identity), async (db) => {
    const request = await db.maybeOne<{
      status: RequestStatus;
      requester_user_id: string;
      ms_tenant_id: string;
      school_name: string;
      contact_email: string;
      contact_phone: string | null;
      address: string | null;
      timezone: string;
      requester_email: string;
      requester_name: string;
    }>(
      `select r.status, r.requester_user_id, r.ms_tenant_id, r.school_name, r.contact_email,
              r.contact_phone, r.address, r.timezone, u.email as requester_email,
              u.display_name as requester_name
         from school_requests r join users u on u.id = r.requester_user_id
        where r.id = $1
          for update of r`,
      [requestId],
    );
    if (!request) throw introuvable("Demande introuvable.");

    const existing = await db.maybeOne<{ id: string }>("select id from schools where request_id = $1", [requestId]);
    if (existing) return existing.id;
    if (request.status === "refusee") throw conflit("Cette demande a été refusée.");

    const school = await db.one<{ id: string }>(
      `insert into schools (name, timezone, ms_tenant_id, contact_email, contact_phone, address, request_id)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning id`,
      [
        request.school_name,
        request.timezone,
        request.ms_tenant_id,
        request.contact_email,
        request.contact_phone,
        request.address,
        requestId,
      ],
    );
    await db.query(
      `insert into memberships (school_id, user_id, email, display_name, roles, status, invited_by, activated_at)
       values ($1, $2, $3, $4, array['admin'], 'actif', $5, now())`,
      [school.id, request.requester_user_id, request.requester_email, request.requester_name, identity.userId],
    );

    // Valeurs de départ, toutes modifiables par l'administrateur local.
    await db.setSchool(school.id);
    await provisionDefaults(db, school.id);

    await db.query(
      `update school_requests
          set status = 'approuvee', decided_by = $2, decided_at = now(), updated_at = now()
        where id = $1`,
      [requestId, identity.userId],
    );
    await db.query(
      "insert into school_request_events (request_id, actor_user_id, kind) values ($1, $2, 'approbation')",
      [requestId, identity.userId],
    );
    await db.query(
      `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
       values ($1, $2, 'etablissement.approuve', 'school', $3, $4)`,
      [school.id, identity.userId, school.id, JSON.stringify({ administrateur: request.requester_email })],
    );
    return school.id;
  });
}

/** Référentiels de départ d'un nouvel établissement. Aucun seuil budgétaire n'est créé. */
export async function provisionDefaults(db: Db, schoolId: string): Promise<void> {
  const now = new Date();
  const startYear = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  await db.query(
    `insert into school_years (school_id, label, start_date, end_date, is_current)
     values ($1, $2, $3, $4, true)`,
    [schoolId, `${startYear}-${startYear + 1}`, `${startYear}-09-01`, `${startYear + 1}-08-31`],
  );
  const cycles = ["Primaire", "Collège", "Lycée"];
  for (let i = 0; i < cycles.length; i++) {
    await db.query("insert into cycles (school_id, name, sort) values ($1, $2, $3)", [schoolId, cycles[i], i]);
  }
  const parcours = [
    "Parcours Avenir",
    "Parcours citoyen",
    "Parcours d'éducation artistique et culturelle",
    "Parcours éducatif de santé",
  ];
  for (let i = 0; i < parcours.length; i++) {
    await db.query("insert into ref_items (school_id, kind, label, sort) values ($1, 'parcours', $2, $3)", [
      schoolId,
      parcours[i],
      i,
    ]);
  }
  await db.query(
    `insert into currencies (school_id, code, label, sort)
     values ($1, 'USD', 'Dollar américain', 0), ($1, 'EUR', 'Euro', 1)`,
    [schoolId],
  );
  const rule = await db.one<{ id: string }>(
    `insert into workflow_rules (school_id, name, is_default)
     values ($1, 'Circuit par défaut', true) returning id`,
    [schoolId],
  );
  await db.query(
    `insert into workflow_rule_steps (school_id, rule_id, position, role, label)
     values ($1, $2, 1, 'chef_etablissement', 'Visa du chef d''établissement')`,
    [schoolId, rule.id],
  );
}

export type SchoolSummary = {
  id: string;
  name: string;
  status: "active" | "suspendue";
  timezone: string;
  msTenantId: string;
  contactEmail: string | null;
  createdAt: Date;
};

/** Vue de gestion : aucune donnée des dossiers n'est exposée. */
export async function listSchools(identity: Identity): Promise<SchoolSummary[]> {
  return withDb(platformContext(identity), async (db) => {
    const rows = await db.query<{
      id: string;
      name: string;
      status: "active" | "suspendue";
      timezone: string;
      ms_tenant_id: string;
      contact_email: string | null;
      created_at: Date;
    }>("select id, name, status, timezone, ms_tenant_id, contact_email, created_at from schools order by name");
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      timezone: r.timezone,
      msTenantId: r.ms_tenant_id,
      contactEmail: r.contact_email,
      createdAt: r.created_at,
    }));
  });
}

export async function setSchoolStatus(
  identity: Identity,
  schoolId: string,
  status: "active" | "suspendue",
): Promise<void> {
  await withDb(platformContext(identity), async (db) => {
    const rows = await db.query(
      "update schools set status = $2, updated_at = now() where id = $1 returning id",
      [schoolId, status],
    );
    if (rows.length === 0) throw introuvable("Établissement introuvable.");
    await db.query(
      `insert into audit_log (school_id, actor_user_id, action, target_type, target_id, data)
       values ($1, $2, 'etablissement.statut', 'school', $3, $4)`,
      [schoolId, identity.userId, schoolId, JSON.stringify({ statut: status })],
    );
  });
}
