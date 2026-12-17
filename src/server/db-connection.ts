// Options de connexion PostgreSQL communes à l'application et aux scripts.
// Fichier sans dépendance : il est aussi chargé par les scripts de migration.

export type SslSetting = "require" | "disable" | "auto";

export type PgConnection = {
  connectionString: string;
  ssl?: { rejectUnauthorized: true };
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", ""]);

/** Paramètres d'URL qui modifieraient le chiffrement à la place de la configuration. */
const SSL_PARAMS = ["sslmode", "ssl", "sslnegotiation", "uselibpqcompat"];

export function readSslSetting(value: string | undefined): SslSetting {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "require") return "require";
  if (v === "disable") return "disable";
  return "auto";
}

/**
 * Décide du chiffrement de la connexion.
 * - « require » : chiffrement avec vérification du certificat du serveur ;
 * - « disable » : aucun chiffrement (réseau privé uniquement) ;
 * - « auto »    : chiffrement vérifié dès que la base n'est pas sur la machine locale.
 *
 * Quand le chiffrement s'applique, les paramètres « sslmode » de l'URL sont
 * retirés : le pilote les ferait passer avant nos options, et une valeur comme
 * « no-verify » désactiverait la vérification du certificat.
 */
export function pgConnection(url: string, setting: SslSetting): PgConnection {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("L'URL de connexion à la base est invalide.");
  }
  const local = LOCAL_HOSTS.has(parsed.hostname.toLowerCase());
  const encrypted = setting === "require" || (setting === "auto" && !local);
  if (!encrypted) return { connectionString: url };
  for (const name of SSL_PARAMS) parsed.searchParams.delete(name);
  return { connectionString: parsed.toString(), ssl: { rejectUnauthorized: true } };
}
