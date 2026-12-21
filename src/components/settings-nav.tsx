"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/parametres", label: "Établissement" },
  { href: "/parametres/annees", label: "Années scolaires" },
  { href: "/parametres/structure", label: "Cycles, niveaux, classes" },
  { href: "/parametres/listes", label: "Listes de référence" },
  { href: "/parametres/devises", label: "Devises" },
  { href: "/parametres/membres", label: "Membres et rôles" },
  { href: "/parametres/circuits", label: "Circuits de validation" },
  { href: "/parametres/calendrier", label: "Périodes du calendrier" },
  { href: "/parametres/modeles", label: "Modèles de tâches" },
  { href: "/parametres/fiches", label: "Suppression de fiches" },
  { href: "/parametres/emails", label: "E-mails" },
  { href: "/parametres/ia", label: "Agent IA" },
];

export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Paramètres" className="mb-6 flex flex-wrap gap-2">
      {LINKS.map((link) => {
        const active = pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              active ? "border-brand bg-brand text-white shadow-xs" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
