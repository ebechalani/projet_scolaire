"use client";

import { useState } from "react";
import { prepareEventProgrammeAction, type PreparedProgramme } from "@/app/actions/events";

type Draft = Extract<PreparedProgramme, { ok: true }>;

/** « Rédiger le programme » : texte proposé, modifiable, à copier. Rien n'est enregistré ni diffusé. */
export function EventProgramme({ eventId, aiEnabled }: { eventId: string; aiEnabled: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const prepare = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    const result = await prepareEventProgrammeAction(eventId);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDraft(result);
    setContent(result.content);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
    } catch {
      setError("La copie automatique n'est pas possible dans ce navigateur : sélectionnez le texte puis copiez-le.");
    }
  };

  return (
    <div className="space-y-3">
      <button type="button" className="btn-primary" onClick={() => void prepare()} disabled={busy}>
        {busy ? "Préparation en cours…" : draft ? "Rédiger à nouveau le programme" : "Rédiger le programme"}
      </button>
      <p className="hint">
        Le programme reprend, dans l&apos;ordre chronologique, les actions déposées rattachées à cet événement
        {aiEnabled ? " ; l'agent IA le met en forme" : ", sans IA"}. C&apos;est une proposition : rien n&apos;est enregistré ni diffusé.
      </p>
      {error ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>
          {error}
        </p>
      ) : null}
      {draft ? (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <p role="status" className={`rounded-md border px-3 py-2 text-sm ${draft.origin === "ia" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-slate-300 bg-slate-50 text-slate-800"}`}>
            <strong>{draft.origin === "ia" ? `Proposition de l'agent IA${draft.model ? ` (${draft.model})` : ""}` : "Programme établi sans IA"}</strong> — {draft.notice}
          </p>
          <label className="block">
            <span className="label">{draft.title}</span>
            <textarea className="input font-mono text-sm" rows={18} value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary" onClick={() => void copy()}>
              Copier le texte
            </button>
            {copied ? (
              <span role="status" className="text-sm font-medium text-emerald-800">
                ✓ Texte copié
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
