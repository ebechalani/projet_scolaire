import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, children, actions, id }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section id={id} className="card">
      {title ? (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {actions}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

type Tone = "info" | "success" | "warning" | "danger" | "neutral";

const ALERT_TONES: Record<Tone, string> = {
  info: "border-blue-200 bg-blue-50 text-blue-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  danger: "border-red-300 bg-red-50 text-red-900",
  neutral: "border-slate-200 bg-slate-50 text-slate-800",
};
const ALERT_PREFIX: Record<Tone, string> = {
  info: "Information",
  success: "Confirmation",
  warning: "Attention",
  danger: "Erreur",
  neutral: "Note",
};

export function Alert({ tone = "info", title, children }: { tone?: Tone; title?: string; children: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-md border px-4 py-3 text-sm ${ALERT_TONES[tone]}`}>
      <p className="font-semibold">{title ?? ALERT_PREFIX[tone]}</p>
      <div className="mt-1 space-y-1">{children}</div>
    </div>
  );
}

const BADGE_TONES: Record<Tone, string> = {
  info: "border-blue-300 bg-blue-50 text-blue-900",
  success: "border-emerald-300 bg-emerald-50 text-emerald-900",
  warning: "border-amber-400 bg-amber-50 text-amber-900",
  danger: "border-red-300 bg-red-50 text-red-900",
  neutral: "border-slate-300 bg-slate-50 text-slate-800",
};

/** Pastille de statut : le texte et le symbole portent l'information, pas la couleur seule. */
export function Badge({ tone = "neutral", symbol, children }: { tone?: Tone; symbol?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${BADGE_TONES[tone]}`}>
      {symbol ? <span aria-hidden="true">{symbol}</span> : null}
      {children}
    </span>
  );
}

const STATUS_STYLE: Record<string, { tone: Tone; symbol: string }> = {
  Brouillon: { tone: "neutral", symbol: "✎" },
  "Reçue, non ouverte": { tone: "info", symbol: "✉" },
  "En cours d'examen": { tone: "info", symbol: "◔" },
  "À compléter": { tone: "warning", symbol: "↩" },
  "Révision en cours": { tone: "warning", symbol: "↻" },
  Validée: { tone: "success", symbol: "✓" },
  "Visa accordé": { tone: "success", symbol: "✓" },
  Réalisée: { tone: "success", symbol: "★" },
  Refusée: { tone: "danger", symbol: "✕" },
  Annulée: { tone: "danger", symbol: "⊘" },
  "Compléments demandés": { tone: "warning", symbol: "↩" },
  "À venir": { tone: "neutral", symbol: "…" },
  Déposée: { tone: "info", symbol: "✉" },
};

export function StatusBadge({ label }: { label: string }) {
  const style = STATUS_STYLE[label] ?? { tone: "neutral" as Tone, symbol: "•" };
  return (
    <Badge tone={style.tone} symbol={style.symbol}>
      {label}
    </Badge>
  );
}

export function Field({ label, htmlFor, hint, children, required }: { label: string; htmlFor?: string; hint?: ReactNode; children: ReactNode; required?: boolean }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
        {required ? <span className="text-red-700"> *</span> : null}
      </label>
      {children}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">{children}</p>;
}

export function DefinitionList({ items }: { items: { term: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.term}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.term}</dt>
          <dd className="mt-0.5 whitespace-pre-line text-sm text-slate-900">{item.value || <span className="text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
