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
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${active ? "border-brand bg-brand text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
