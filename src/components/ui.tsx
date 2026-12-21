import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        <h1 className="text-[1.7rem] font-bold leading-tight tracking-tight text-slate-900">{title}</h1>
        {subtitle ? <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, children, actions, id }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section id={id} className="card">
      {title ? (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {actions}
        </header>
      ) : null}
      <div className="p-5">{children}</div>
    </section>
  );
}

type Tone = "info" | "success" | "warning" | "danger" | "neutral";

const ALERT_TONES: Record<Tone, string> = {
  info: "border-blue-200 border-l-blue-500 bg-blue-50 text-blue-950",
  success: "border-emerald-200 border-l-emerald-500 bg-emerald-50 text-emerald-950",
  warning: "border-amber-200 border-l-amber-500 bg-amber-50 text-amber-950",
  danger: "border-red-200 border-l-red-500 bg-red-50 text-red-950",
  neutral: "border-slate-200 border-l-slate-400 bg-slate-50 text-slate-800",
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
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-lg border border-l-4 px-4 py-3 text-sm leading-relaxed ${ALERT_TONES[tone]}`}>
      <p className="font-semibold">{title ?? ALERT_PREFIX[tone]}</p>
      <div className="mt-1 space-y-1">{children}</div>
    </div>
  );
}

const BADGE_TONES: Record<Tone, string> = {
  info: "bg-blue-50 text-blue-800 ring-blue-600/25",
  success: "bg-emerald-50 text-emerald-800 ring-emerald-600/25",
  warning: "bg-amber-50 text-amber-900 ring-amber-600/30",
  danger: "bg-red-50 text-red-800 ring-red-600/25",
  neutral: "bg-slate-100 text-slate-700 ring-slate-500/25",
};

/** Pastille de statut : le texte et le symbole portent l'information, pas la couleur seule. */
export function Badge({ tone = "neutral", symbol, children }: { tone?: Tone; symbol?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${BADGE_TONES[tone]}`}>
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
  return <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center text-sm text-slate-600">{children}</p>;
}

export function DefinitionList({ items }: { items: { term: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.term}>
          <dt className="eyebrow">{item.term}</dt>
          <dd className="mt-1 whitespace-pre-line text-sm text-slate-900">{item.value || <span className="text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
