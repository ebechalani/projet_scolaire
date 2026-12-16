"use client";

import { useState } from "react";
import { prepareDocumentAction, saveDocumentAction, type PreparedDocument } from "@/app/actions/documents";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DocumentEditor } from "@/components/document-editor";
import { defaultDocumentTitle, isFamilyDocument } from "@/domain/redaction";
import { DOCUMENT_KIND_LABELS, DOCUMENT_KINDS, type DocumentKind } from "@/domain/referentiel";

type Draft = Omit<Extract<PreparedDocument, { ok: true }>, "ok" | "origin"> & { origin: "ia" | "gabarit" | "manuel" };

const KIND_HINTS: Record<DocumentKind, string> = {
  circulaire: "Lettre aux parents avec coupon-réponse.",
  message_familles: "Quelques lignes pour la messagerie de l'établissement.",
  note_personnel: "Logistique utile aux collègues : encadrement, cours perturbés.",
  programme: "Déroulement de l'action, dans l'ordre.",
};

/** « Préparer un document » : choix du type, proposition modifiable, intégration sur accord. */
export function DocumentComposer({ projectId, projectTitle, aiEnabled }: { projectId: string; projectTitle: string; aiEnabled: boolean }) {
  const [kind, setKind] = useState<DocumentKind>("circulaire");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prepare = async () => {
    setBusy(true);
    setError(null);
    const result = await prepareDocumentAction(projectId, kind);
    setBusy(false);
    if (result.ok) setDraft(result);
    else setError(result.error);
  };

  const blank = () =>
    setDraft({ kind, title: defaultDocumentTitle(kind, projectTitle), content: "", origin: "manuel", model: null, notice: "" });

  if (!draft) {
    return (
      <div className="space-y-3">
        <fieldset>
          <legend className="label">Document à préparer</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {DOCUMENT_KINDS.map((k) => (
              <label key={k} className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${kind === k ? "border-brand bg-white ring-2 ring-brand/30" : "border-slate-300 bg-white"}`}>
                <input type="radio" name="kind-choice" className="mt-1" checked={kind === k} onChange={() => setKind(k)} />
                <span>
                  <span className="block font-semibold text-slate-900">{DOCUMENT_KIND_LABELS[k]}</span>
                  <span className="block text-slate-600">{KIND_HINTS[k]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={prepare} disabled={busy}>
            {busy ? "Préparation en cours…" : "Préparer un document"}
          </button>
          <button type="button" className="btn-secondary" onClick={blank} disabled={busy}>
            Rédiger à la main
          </button>
        </div>
        <p className="hint">
          La préparation propose un texte à partir de la fiche{aiEnabled ? ", rédigé par l'agent IA" : ", sans IA"}. Rien n&apos;est ajouté au dossier
          sans votre accord.
        </p>
        {error ? (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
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
      <input type="hidden" name="kind" value={draft.kind} />
      <input type="hidden" name="origin" value={draft.origin} />
      <input type="hidden" name="aiModel" value={draft.model ?? ""} />
      <p className="text-sm font-semibold text-slate-900">{DOCUMENT_KIND_LABELS[draft.kind]}</p>
      {draft.origin === "manuel" ? (
        <p role="status" className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800">
          <strong>Rédaction manuelle</strong> — rédigez ou collez votre texte en vous aidant des informations de la fiche affichées à côté.
        </p>
      ) : (
        <p role="status" className={`rounded-md border px-3 py-2 text-sm ${draft.origin === "ia" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-slate-300 bg-slate-50 text-slate-800"}`}>
          <strong>{draft.origin === "ia" ? "Proposition de l'agent IA" : "Généré sans IA"}</strong> — {draft.notice} Les mentions « [à compléter] »
          signalent une information absente de la fiche : complétez-les avant diffusion.
        </p>
      )}
      {isFamilyDocument(draft.kind) ? null : (
        <p className="hint">Document interne : il n&apos;est pas destiné aux familles.</p>
      )}
      <DocumentEditor
        key={`${draft.kind}-${draft.origin}`}
        projectId={projectId}
        initialTitle={draft.title}
        initialContent={draft.content}
        aiEnabled={aiEnabled}
        rows={18}
        contentLabel={draft.origin === "manuel" ? "Texte" : "Texte proposé (modifiable)"}
      />
      <div className="flex flex-wrap gap-2">
        <SubmitButton>Intégrer ce document au dossier</SubmitButton>
        <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>
          Abandonner
        </button>
      </div>
    </ActionForm>
  );
}

export function PrintButton() {
  return (
    <button type="button" className="btn-primary no-print" onClick={() => window.print()}>
      Imprimer
    </button>
  );
}
