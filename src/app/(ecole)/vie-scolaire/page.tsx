import Link from "next/link";
import { handleDisruptionAction } from "@/app/actions/vie-scolaire";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Card, Empty, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { HANDLING_STATUS_LABELS, HANDLING_STATUSES } from "@/domain/referentiel";
import { asActor, hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { canViewVieScolaire, listDisruptions } from "@/server/services/vie-scolaire";

export const metadata = { title: "Vie scolaire" };

export default async function VieScolairePage() {
  const actor = await requireActor();
  if (!canViewVieScolaire(actor)) {
    return (
      <>
        <PageHeader title="Vie scolaire" />
        <Alert tone="warning" title="Accès réservé">
          <p>Cette page est réservée à la vie scolaire et à la direction.</p>
        </Alert>
      </>
    );
  }
  const projects = await asActor(actor, (db) => listDisruptions(db, actor));
  const canHandle = hasRole(actor, "vie_scolaire");
  const pending = projects.reduce((n, p) => n + p.pending, 0);
  const tz = actor.school.timezone;

  return (
    <>
      <PageHeader
        title="Vie scolaire — cours perturbés"
        subtitle={
          projects.length === 0
            ? "Actions déposées ou validées qui perturbent des cours."
            : `${pending} cours à traiter. Un remplacement n'est indiqué comme prévu que lorsqu'un membre de la vie scolaire l'a saisi.`
        }
      />
      {projects.length === 0 ? (
        <Empty>Aucune action à venir ne signale de cours perturbé.</Empty>
      ) : (
        <div className="space-y-6">
          {projects.map((p) => (
            <Card
              key={p.projectId}
              title={p.title}
              actions={
                <Badge tone={p.confirmed ? "success" : "info"} symbol={p.confirmed ? "✓" : "◔"}>
                  {p.statusLabel}
                </Badge>
              }
            >
              <p className="text-sm text-slate-800">
                {[p.typeLabel, p.period, p.classNames.join(", ")].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm text-slate-700">
                Organisée par {p.organizerName}
                {p.staff.length > 0 ? ` · encadrement : ${p.staff.join(", ")}` : ""}
              </p>
              {!p.confirmed ? (
                <p className="mt-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                  Fiche en cours de validation : ces informations sont prévisionnelles et peuvent encore changer.
                </p>
              ) : null}
              {p.coursPerturbes ? (
                <p className="mt-2 whitespace-pre-line text-sm text-slate-800">
                  <span className="font-semibold">Précisions de l&apos;organisateur :</span> {p.coursPerturbes}
                </p>
              ) : null}
              {p.remplacements ? (
                <p className="whitespace-pre-line text-sm text-slate-800">
                  <span className="font-semibold">Remplacements souhaités :</span> {p.remplacements}
                </p>
              ) : null}

              {p.lines.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">Aucun créneau détaillé : seules les précisions ci-dessus ont été saisies.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {p.lines.map((line) => (
                    <li key={line.id} className="rounded-md border border-slate-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm text-slate-900">
                          <span className="font-semibold first-letter:uppercase">{line.when}</span>
                          {[line.className, line.subject, line.teacher].filter(Boolean).length > 0
                            ? ` — ${[line.className, line.subject, line.teacher].filter(Boolean).join(" · ")}`
                            : ""}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {line.needsReplacement ? (
                            <Badge tone="warning" symbol="⚠">
                              Remplacement demandé
                            </Badge>
                          ) : null}
                          {line.handling ? (
                            <Badge tone={line.handling.status === "remplacement_prevu" ? "success" : "neutral"} symbol="✓">
                              {HANDLING_STATUS_LABELS[line.handling.status]}
                            </Badge>
                          ) : (
                            <Badge tone="danger" symbol="!">
                              À traiter
                            </Badge>
                          )}
                        </div>
                      </div>
                      {line.note ? <p className="mt-1 text-sm text-slate-700">{line.note}</p> : null}
                      {line.handling ? (
                        <p className="mt-1 text-sm text-slate-700">
                          {line.handling.note ? `${line.handling.note} — ` : ""}
                          saisi par {line.handling.byName} le {formatInstant(line.handling.at, tz)}
                        </p>
                      ) : null}
                      {canHandle ? (
                        <ActionForm action={handleDisruptionAction} className="mt-2 grid gap-2 sm:grid-cols-6" hideSuccess>
                          <input type="hidden" name="projectId" value={p.projectId} />
                          <input type="hidden" name="disruptionId" value={line.id} />
                          <label className="sm:col-span-2">
                            <span className="label">Traitement</span>
                            <select name="status" className="input" defaultValue={line.handling?.status ?? ""} required>
                              <option value="" disabled>
                                Choisir
                              </option>
                              {HANDLING_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {HANDLING_STATUS_LABELS[s]}
                                </option>
                              ))}
                              {line.handling ? <option value="a_traiter">Remettre « à traiter »</option> : null}
                            </select>
                          </label>
                          <label className="sm:col-span-3">
                            <span className="label">Précision (obligatoire pour un remplacement prévu)</span>
                            <input name="note" className="input" maxLength={1000} defaultValue={line.handling?.note ?? ""} />
                          </label>
                          <div className="flex items-end">
                            <SubmitButton className="btn-secondary">Enregistrer</SubmitButton>
                          </div>
                        </ActionForm>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint mt-3">
                Le détail du dossier reste réservé aux personnes autorisées.{" "}
                {hasRole(actor, "chef_etablissement", "proviseur_adjoint", "direction_cycle") ? (
                  <Link href={`/fiches/${p.projectId}`} prefetch={false} className="link">
                    Ouvrir le dossier
                  </Link>
                ) : null}
              </p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
