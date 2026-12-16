import Link from "next/link";
import { Alert } from "@/components/ui";
import type { Missing } from "@/domain/fiche";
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
