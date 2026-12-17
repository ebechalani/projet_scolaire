import type { NextConfig } from "next";

// Choix assumé : Cache Components reste désactivé. Toutes les pages dépendent
// de la session et de l'établissement actif ; aucun rendu n'est mis en cache
// ni partagé entre utilisateurs ou entre écoles.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pg", "pdfkit", "nodemailer"],
  experimental: {
    // Les pièces jointes (4 Mo au plus) passent par une action serveur.
    serverActions: { bodySizeLimit: "5mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
