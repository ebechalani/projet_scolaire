import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Polices hébergées par l'application elle-même (next/font) : aucune requête
// vers un service tiers depuis le navigateur des utilisateurs.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap", variable: "--font-jakarta", weight: ["600", "700"] });

export const metadata: Metadata = {
  title: { default: "Projets scolaires", template: "%s · Projets scolaires" },
  description: "Gestion des projets et actions pédagogiques des établissements scolaires.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`h-full antialiased ${inter.variable} ${jakarta.variable}`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
