import { Card } from "@/components/ui";
import { A_COMPLETER } from "@/domain/circulaire";
import { formatPeriod } from "@/domain/dates";
import type { DocumentFacts } from "@/domain/redaction";

type Row = [string, string | null];

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{term}</dt>
          <dd className="whitespace-pre-line text-slate-900">{value && value.trim() !== "" ? value : <span className="font-semibold text-amber-800">{A_COMPLETER}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Données de la fiche utiles à la rédaction, affichées à côté de l'éditeur. */
export function FactsPanel({ facts, aiEnabled }: { facts: DocumentFacts; aiEnabled: boolean }) {
  const family: Row[] = [
    ["Établissement", facts.schoolName],
    ["Intitulé", facts.title],
    ["Type", facts.typeLabel],
    ["Public", [...facts.classes, facts.groupes].filter(Boolean).join(", ")],
    ["Date et horaires", formatPeriod(facts.startDate, facts.endDate, facts.startTime, facts.endTime)],
    ["Lieu ou destination", facts.location],
    ...(facts.transport !== null ? ([["Transport", facts.transport]] as Row[]) : []),
    ...(facts.meetingPoint !== null ? ([["Lieu de rendez-vous", facts.meetingPoint]] as Row[]) : []),
    ["Programme", facts.programme],
    ...(facts.etapes !== null ? ([["Étapes jour par jour", facts.etapes]] as Row[]) : []),
    ...(facts.reunion !== null ? ([["Réunion des parents", facts.reunion]] as Row[]) : []),
    ["Objectifs", facts.objectifs],
    ["Contribution des familles", facts.familyContribution],
    ["Enseignant organisateur", facts.organizerName],
  ];
  const staffRows: Row[] = [
    ["Accompagnateurs", facts.staff.accompagnateurs.join(", ")],
    ["Intervenants extérieurs", facts.staff.intervenants],
    ["Cours perturbés", [...facts.staff.perturbations, facts.staff.coursPerturbes].filter(Boolean).join("\n")],
    ["Remplacements à prévoir", facts.staff.remplacements],
    ["Informations pour les équipes", facts.staff.infoInterne],
    ["Matériel", facts.staff.materiel],
    ["Locaux", facts.staff.locaux],
  ];
  const staff = staffRows.filter(([, value]) => value !== null && value.trim() !== "");

  return (
    <Card title="Informations utiles de la fiche">
      <Rows rows={family} />
      {staff.length > 0 ? (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <p className="mb-2 text-sm font-semibold text-slate-900">Réservé au personnel</p>
          <Rows rows={staff} />
          <p className="hint mt-2">Ces informations ne servent qu&apos;à la note au personnel : elles ne figurent jamais dans un document pour les familles.</p>
        </div>
      ) : null}
      <p className="hint mt-3">
        Les notes internes, les visas, le détail du budget et la part de l&apos;établissement ne sont jamais repris dans un document.{" "}
        {aiEnabled
          ? "Lors d'une préparation, seules les informations utiles au document demandé sont transmises au fournisseur d'IA configuré par l'établissement ; les pièces jointes ne le sont jamais."
          : "Aucun fournisseur d'IA n'est configuré sur ce serveur : les documents sont générés sans IA et aucune donnée n'est transmise à l'extérieur."}
      </p>
    </Card>
  );
}
