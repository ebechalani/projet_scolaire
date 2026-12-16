"use client";

import { useRef, useState } from "react";
import { rewriteSelectionAction } from "@/app/actions/documents";
import { REWRITE_MODE_LABELS, REWRITE_MODES, type RewriteMode } from "@/domain/redaction";

type Suggestion = { start: number; end: number; original: string; text: string; model: string };

/**
 * Champs « titre » et « texte » d'un document, à placer dans un formulaire.
 * Avec un fournisseur d'IA configuré, un passage sélectionné peut être
 * reformulé : la proposition n'est appliquée qu'après accord.
 */
export function DocumentEditor({
  projectId,
  initialTitle,
  initialContent,
  aiEnabled,
  rows = 20,
  contentLabel = "Texte",
}: {
  projectId: string;
  initialTitle: string;
  initialContent: string;
  aiEnabled: boolean;
  rows?: number;
  contentLabel?: string;
}) {
  const [content, setContent] = useState(initialContent);
  const [mode, setMode] = useState<RewriteMode>("corriger");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const rewrite = async () => {
    const element = area.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const original = content.slice(start, end);
    setError(null);
    setSuggestion(null);
    if (original.trim().length < 10) {
      setError("Sélectionnez d'abord, dans le texte, le passage à reformuler.");
      return;
    }
    setBusy(true);
    const result = await rewriteSelectionAction(projectId, original, mode);
    setBusy(false);
    if (result.ok) setSuggestion({ start, end, original, text: result.text, model: result.model });
    else setError(result.error);
  };

  const apply = () => {
    if (!suggestion) return;
    // Le texte a pu changer entre-temps : on ne remplace que le passage d'origine, s'il est toujours là.
    if (content.slice(suggestion.start, suggestion.end) !== suggestion.original) {
      setError("Le texte a été modifié depuis la demande : la proposition n'a pas été appliquée.");
      setSuggestion(null);
      return;
    }
    setContent(content.slice(0, suggestion.start) + suggestion.text + content.slice(suggestion.end));
    setSuggestion(null);
  };

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Titre du document</span>
        <input name="title" className="input" defaultValue={initialTitle} maxLength={200} />
      </label>
      <label className="block">
        <span className="label">{contentLabel}</span>
        <textarea
          ref={area}
          name="content"
          className="input font-mono"
          rows={rows}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            setSuggestion(null);
          }}
        />
      </label>
      <p className="hint">Vous pouvez rédiger, coller un texte existant et corriger librement.</p>
      {aiEnabled ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <label>
              <span className="label">Reformuler la sélection</span>
              <select className="input" value={mode} onChange={(e) => setMode(e.target.value as RewriteMode)}>
                {REWRITE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {REWRITE_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-secondary" onClick={rewrite} disabled={busy}>
              {busy ? "Reformulation en cours…" : "Proposer une reformulation"}
            </button>
          </div>
          <p className="hint">Seul le passage sélectionné est transmis à l&apos;agent IA. Le texte n&apos;est modifié qu&apos;avec votre accord.</p>
          {suggestion ? (
            <div role="status" className="mt-3 space-y-2 rounded-md border border-blue-200 bg-white p-3 text-sm">
              <p className="font-semibold text-blue-900">Proposition de l&apos;agent IA ({suggestion.model})</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Passage actuel</p>
                  <p className="whitespace-pre-line text-slate-700">{suggestion.original}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Passage proposé</p>
                  <p className="whitespace-pre-line text-slate-900">{suggestion.text}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" onClick={apply}>
                  Remplacer le passage
                </button>
                <button type="button" className="btn-secondary" onClick={() => setSuggestion(null)}>
                  Ignorer la proposition
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="hint">La reformulation d&apos;une sélection nécessite un fournisseur d&apos;IA, qui n&apos;est pas configuré sur ce serveur.</p>
      )}
      {error ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>
          {error}
        </p>
      ) : null}
    </div>
  );
}
