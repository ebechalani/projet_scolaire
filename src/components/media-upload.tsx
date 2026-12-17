"use client";

import { useState } from "react";
import { addMediaAction } from "@/app/actions/medias";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { MEDIA_KIND_LABELS, MEDIA_KINDS, type MediaKind } from "@/domain/referentiel";

/** Dépôt d'un média : le poids est contrôlé avant l'envoi, puis de nouveau par le serveur. */
export function MediaUpload({ projectId, maxBytes, extensions }: { projectId: string; maxBytes: number; extensions: Record<MediaKind, string[]> }) {
  const [kind, setKind] = useState<MediaKind>("photo");
  const [tooBig, setTooBig] = useState(false);
  return (
    <ActionForm action={addMediaAction} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Nature</span>
          <select name="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as MediaKind)}>
            {MEDIA_KINDS.map((k) => (
              <option key={k} value={k}>
                {MEDIA_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Fichier</span>
          <input
            type="file"
            name="file"
            required
            className="input"
            accept={extensions[kind].map((e) => `.${e}`).join(",")}
            onChange={(e) => setTooBig((e.target.files?.[0]?.size ?? 0) > maxBytes)}
          />
        </label>
        <label className="block">
          <span className="label">Légende (facultative)</span>
          <input name="caption" className="input" maxLength={300} placeholder="Atelier d'expérimentation au musée" />
        </label>
      </div>
      <p className="hint">
        {Math.round(maxBytes / (1024 * 1024))} Mo au plus. Formats : {extensions[kind].join(", ")}. Le média est déposé <strong>privé</strong> ; les informations
        cachées d&apos;une image (lieu de la prise de vue, appareil) sont retirées à l&apos;enregistrement. N&apos;écrivez aucun nom d&apos;élève dans la légende.
      </p>
      {tooBig ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>Ce fichier dépasse la taille autorisée : il ne sera pas envoyé.
        </p>
      ) : (
        <SubmitButton className="btn-secondary">Déposer dans la médiathèque</SubmitButton>
      )}
    </ActionForm>
  );
}
