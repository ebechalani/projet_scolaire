import Link from "next/link";
import { Alert } from "@/components/ui";
import type { Missing } from "@/domain/fiche";
import { formatPeriod } from "@/domain/dates";
import { PERIOD_KIND_LABELS } from "@/domain/referentiel";
import type { PeriodAlert } from "@/server/services/periods";
import type { Conflict } from "@/server/services/projects";

const RESOURCE_LABELS = { classe: "Classe", personne: "Personne", salle: "Salle" } as const;

export function ConflictList({ conflicts }: { conflicts: Conflict[] }) {
  if (conflicts.length === 0) return null;
  return (
    <Alert tone="warning" title="Chevauchement possible avec une autre action">
      <ul className="list-disc space-y-1 pl-5">
        {conflicts.map((c, i) => (
          <li key={i}>
            {c.resources.map((r) => `${RESOURCE_LABELS[r.kind]} ${r.label}`).join(", ")} — déjà mobilisé(e) {c.slot}
            {c.title ? (
              <>
                {" "}
                par{" "}
                {c.projectId ? (
                  <Link className="link" prefetch={false} href={`/fiches/${c.projectId}`}>
                    {c.title}
                  </Link>
                ) : (
                  <>« {c.title} »</>
                )}
              </>
            ) : (
              " par un projet qui n'est pas encore partagé"
            )}
            .
          </li>
        ))}
      </ul>
      <p>Ce signalement n&apos;empêche pas le dépôt : vérifiez simplement que la situation est voulue.</p>
    </Alert>
  );
}

/** Périodes sensibles (alerte : on peut poursuivre) ou bloquées (dépôt empêché sauf dérogation). */
export function PeriodList({ periods }: { periods: PeriodAlert[] }) {
  if (periods.length === 0) return null;
  return (
    <div className="space-y-3">
      {periods.map((p) => {
        const dates = formatPeriod(p.period.startDate, p.period.endDate, null, null);
        const title = `${PERIOD_KIND_LABELS[p.period.kind]} : ${p.period.label}`;
        if (p.blocking) {
          return (
            <Alert key={p.period.id} tone="danger" title={`Dépôt impossible — ${title}`}>
              <p>
                {dates}. Motif : {p.period.reason}
              </p>
              <p>
                Changez la date de l&apos;action ou demandez une dérogation à l&apos;administration de l&apos;établissement : elle est nominative et
                reste tracée dans le dossier.
              </p>
            </Alert>
          );
        }
        return (
          <Alert key={p.period.id} tone="warning" title={title}>
            <p>
              {dates}. Motif : {p.period.reason}
            </p>
            {p.exception ? (
              <p>
                <strong>Dérogation accordée</strong> à {p.exception.memberName} par {p.exception.grantedByName} — {p.exception.reason}. Le dépôt est
                possible et la dérogation sera inscrite à l&apos;historique du dossier.
              </p>
            ) : p.period.kind === "bloquee" ? (
              <p>{p.note ?? "Vérifiez que cette fiche n'est pas concernée."}</p>
            ) : (
              <p>{p.note ?? "Ce signalement n'empêche pas le dépôt : vérifiez simplement que la date convient."}</p>
            )}
          </Alert>
        );
      })}
    </div>
  );
}

export function MissingList({ projectId, missing }: { projectId: string; missing: Missing[] }) {
  if (missing.length === 0) return null;
  return (
    <Alert tone="warning" title={`${missing.length} point${missing.length > 1 ? "s" : ""} à compléter avant le dépôt`}>
      <ul className="list-disc space-y-1 pl-5">
        {missing.map((m, i) => (
          <li key={i}>
            <Link className="link" prefetch={false} href={`/fiches/${projectId}/fiche?etape=${m.step}&champ=${m.field}`}>
              {m.message}
            </Link>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
