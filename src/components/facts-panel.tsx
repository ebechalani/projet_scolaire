import { Card } from "@/components/ui";
import { A_COMPLETER, type CirculaireFacts } from "@/domain/circulaire";
import { formatPeriod } from "@/domain/dates";

/** Données de la fiche reprises dans les documents destinés aux familles. */
export function FactsPanel({ facts, aiEnabled }: { facts: CirculaireFacts; aiEnabled: boolean }) {
  const rows: [string, string | null][] = [
    ["Établissement", facts.schoolName],
    ["Intitulé", facts.title],
    ["Type", facts.typeLabel],
    ["Public", [...facts.classes, facts.groupes].filter(Boolean).join(", ")],
    ["Date et horaires", formatPeriod(facts.startDate, facts.endDate, facts.startTime, facts.endTime)],
    ["Lieu ou destination", facts.location],
    ...(facts.transport !== null ? ([["Transport", facts.transport]] as [string, string][]) : []),
    ...(facts.meetingPoint !== null ? ([["Lieu de rendez-vous", facts.meetingPoint]] as [string, string][]) : []),
    ["Programme", facts.programme],
    ["Objectifs", facts.objectifs],
    ["Contribution des familles", facts.familyContribution],
    ["Enseignant organisateur", facts.organizerName],
  ];
  return (
    <Card title="Informations utiles de la fiche">
      <dl className="space-y-2 text-sm">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{term}</dt>
            <dd className="whitespace-pre-line text-slate-900">{value && value.trim() !== "" ? value : <span className="font-semibold text-amber-800">{A_COMPLETER}</span>}</dd>
          </div>
        ))}
      </dl>
      <p className="hint mt-3">
        Seules ces informations servent à rédiger un document pour les familles. Les notes internes, les visas, le détail du budget et la part de
        l&apos;établissement n&apos;y figurent jamais.{" "}
        {aiEnabled
          ? "Elles sont transmises au fournisseur d'IA configuré par l'établissement lors d'une préparation."
          : "Aucun fournisseur d'IA n'est configuré sur ce serveur : les documents sont générés sans IA et aucune donnée n'est transmise à l'extérieur."}
      </p>
    </Card>
  );
}
