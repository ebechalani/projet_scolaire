"use client";

import { useState } from "react";
import { addAttachmentAction } from "@/app/actions/attachments";
import { ActionForm, SubmitButton } from "@/components/action-form";

/** Ajout d'une pièce : le poids est contrôlé avant l'envoi, puis de nouveau par le serveur. */
export function AttachmentUpload({
  projectId,
  maxBytes,
  extensions,
  category = "piece",
  placeholder = "Devis du transporteur, programme du musée…",
  submitLabel = "Joindre au dossier",
}: {
  projectId: string;
  maxBytes: number;
  extensions: string[];
  category?: "piece" | "compte_rendu_formation";
  placeholder?: string;
  submitLabel?: string;
}) {
  const [tooBig, setTooBig] = useState(false);
  return (
    <ActionForm action={addAttachmentAction} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="category" value={category} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Fichier</span>
          <input
            type="file"
            name="file"
            required
            className="input"
            accept={extensions.map((e) => `.${e}`).join(",")}
            onChange={(e) => setTooBig((e.target.files?.[0]?.size ?? 0) > maxBytes)}
          />
        </label>
        <label className="block">
          <span className="label">Intitulé (facultatif)</span>
          <input name="label" className="input" maxLength={200} placeholder={placeholder} />
        </label>
      </div>
      <p className="hint">
        {Math.round(maxBytes / (1024 * 1024))} Mo au plus par fichier. Formats acceptés : {extensions.join(", ")}. Ne joignez ni liste nominative d&apos;élèves ni
        document médical.
      </p>
      {tooBig ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>Ce fichier dépasse la taille autorisée : il ne sera pas envoyé.
        </p>
      ) : (
        <SubmitButton className="btn-secondary">{submitLabel}</SubmitButton>
      )}
    </ActionForm>
  );
}
