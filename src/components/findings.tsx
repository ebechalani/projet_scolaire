import { Alert } from "@/components/ui";
import { FINDING_FIELD_LABELS, type Finding } from "@/domain/verification";

/** Écarts entre un document et la fiche : les deux valeurs sont toujours montrées. */
export function FindingList({ findings }: { findings: Finding[] }) {
  if (findings.length === 0) return null;
  return (
    <ul className="space-y-2">
      {findings.map((f, i) => (
        <li key={i} className={`rounded-md border px-3 py-2 text-sm ${f.level === "contradiction" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          <p className="font-semibold">
            <span aria-hidden="true">{f.level === "contradiction" ? "✕ " : "⚠ "}</span>
            {f.level === "contradiction" ? "Contradiction" : "À vérifier"} — {FINDING_FIELD_LABELS[f.field]}
          </p>
          <p>{f.message}</p>
          <dl className="mt-1 grid gap-x-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">Dans la fiche</dt>
              <dd className="whitespace-pre-line">{f.ficheValue || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">Dans le document</dt>
              <dd className="whitespace-pre-line">{f.documentValue || "—"}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

export function FindingAlert({ findings }: { findings: Finding[] }) {
  if (findings.length === 0) return null;
  const contradictions = findings.filter((f) => f.level === "contradiction").length;
  return (
    <Alert
      tone={contradictions > 0 ? "danger" : "warning"}
      title={contradictions > 0 ? `${contradictions} contradiction${contradictions > 1 ? "s" : ""} avec la fiche` : "Points à vérifier"}
    >
      <p>Contrôle automatique du texte par rapport à la fiche. Corrigez le document ou la fiche, puis enregistrez.</p>
      <FindingList findings={findings} />
    </Alert>
  );
}
