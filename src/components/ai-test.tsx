"use client";

import { useState } from "react";
import { testAiConnectionAction } from "@/app/actions/ai";
import type { AiTestResult } from "@/server/ai";

export function AiTest() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiTestResult | null>(null);

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await testAiConnectionAction());
    } catch {
      setResult({ ok: false, message: "L'essai n'a pas pu être lancé." });
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <button type="button" className="btn-primary" onClick={() => void run()} disabled={busy}>
        {busy ? "Essai en cours…" : "Tester la connexion"}
      </button>
      <p className="hint">L&apos;essai pose une question d&apos;un mot au fournisseur : aucune donnée de l&apos;établissement n&apos;est transmise.</p>
      {result ? (
        result.ok ? (
          <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <strong>✓ Connexion réussie.</strong> Le modèle « {result.model} » a répondu.
          </p>
        ) : (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
            <strong>Échec — </strong>
            {result.message}
          </p>
        )
      ) : null}
    </div>
  );
}
