// Minimisation des données transmises à un fournisseur d'IA, quel qu'il soit.
// Le fournisseur ne reçoit jamais la fiche : seulement ce que renvoient ces fonctions.

import type { CirculaireFacts } from "@/domain/circulaire";
import { formatPeriod } from "@/domain/dates";
import { isFamilyDocument, type DocumentFacts } from "@/domain/redaction";
import type { DocumentKind } from "@/domain/referentiel";

/** Les données envoyées pour un document « familles » se limitent à ce que les familles liront. */
export function circulairePayload(facts: CirculaireFacts): Record<string, unknown> {
  return {
    etablissement: facts.schoolName,
    intitule: facts.title,
    type_action: facts.typeLabel,
    classes: facts.classes,
    groupes: facts.groupes,
    date_et_horaires: facts.startDate
      ? formatPeriod(facts.startDate, facts.endDate, facts.startTime, facts.endTime)
      : "",
    lieu: facts.location,
    transport: facts.transport,
    lieu_de_rendez_vous: facts.meetingPoint,
    programme: facts.programme,
    objectifs: facts.objectifs,
    participation_des_familles: facts.familyContribution,
    signataire: facts.organizerName,
  };
}

/**
 * Données transmises selon le destinataire. Aucune liste d'élèves, aucune note
 * interne, aucun détail du budget, quel que soit le document.
 */
export function documentPayload(kind: DocumentKind, facts: DocumentFacts): Record<string, unknown> {
  const base = circulairePayload(facts);
  if (isFamilyDocument(kind)) return base;
  if (kind === "programme") {
    const { objectifs: _objectifs, participation_des_familles: _participation, signataire: _signataire, ...rest } = base;
    void _objectifs;
    void _participation;
    void _signataire;
    return { ...rest, etapes_jour_par_jour: facts.etapes, reunion_des_parents: facts.reunion };
  }
  const { participation_des_familles: _participation, ...rest } = base;
  void _participation;
  return {
    ...rest,
    accompagnateurs: facts.staff.accompagnateurs,
    intervenants_exterieurs: facts.staff.intervenants,
    cours_perturbes: facts.staff.perturbations,
    precisions_cours_perturbes: facts.staff.coursPerturbes,
    remplacements_a_prevoir: facts.staff.remplacements,
    materiel: facts.staff.materiel,
    locaux: facts.staff.locaux,
    informations_pour_les_equipes: facts.staff.infoInterne,
  };
}
