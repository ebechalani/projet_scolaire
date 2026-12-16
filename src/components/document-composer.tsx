"use client";

import { useState } from "react";
import { prepareCirculaireAction, saveDocumentAction, type PreparedDocument } from "@/app/actions/documents";
import { ActionForm, SubmitButton } from "@/components/action-form";

type Proposal = Extract<PreparedDocument, { ok: true }>;

export function DocumentComposer({ projectId }: { projectId: string }) {
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prepare = async () => {
    setBusy(true);
    setError(null);
    const result = await prepareCirculaireAction(projectId);
    setBusy(false);
    if (result.ok) setProposal(result);
    else setError(result.error);
  };

  if (!proposal) {
    return (
      <div>
        <button type="button" className="btn-primary" onClick={prepare} disabled={busy}>
          {busy ? "Préparation en cours…" : "Préparer une circulaire"}
        </button>
        <p className="hint">Propose un texte à partir de la fiche. Rien n&apos;est ajouté au dossier sans votre accord.</p>
        {error ? (
          <p role="alert" className="mt-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
            <strong>Erreur — </strong>
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <ActionForm action={saveDocumentAction} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="kind" value="circulaire" />
      <input type="hidden" name="origin" value={proposal.origin} />
      <input type="hidden" name="aiModel" value={proposal.model ?? ""} />
      <p role="status" className={`rounded-md border px-3 py-2 text-sm ${proposal.origin === "ia" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-slate-300 bg-slate-50 text-slate-800"}`}>
        <strong>{proposal.origin === "ia" ? "Proposition de l'agent IA" : "Généré sans IA"}</strong> — {proposal.notice} Les mentions « [à compléter] » signalent une
        information absente de la fiche : complétez-les avant diffusion.
      </p>
      <label className="block">
        <span className="label">Titre du document</span>
        <input name="title" className="input" defaultValue={proposal.title} maxLength={200} />
      </label>
      <label className="block">
        <span className="label">Texte proposé (modifiable)</span>
        <textarea name="content" className="input font-mono" rows={18} defaultValue={proposal.content} />
      </label>
      <div className="flex flex-wrap gap-2">
        <SubmitButton>Intégrer ce document au dossier</SubmitButton>
        <button type="button" className="btn-secondary" onClick={() => setProposal(null)}>
          Abandonner la proposition
        </button>
      </div>
    </ActionForm>
  );
}

export function PrintButton() {
  return (
    <button type="button" className="btn-primary no-print" onClick={() => window.print()}>
      Imprimer ou enregistrer en PDF
    </button>
  );
}
