// Lecture d'une liste de personnes collée par l'administrateur local
// (copie depuis Outlook, Teams, un tableur ou un fichier texte).

export type ImportEntry = { email: string; displayName: string };

/** Nombre maximal de personnes par import : au-delà, la liste est refusée. */
export const IMPORT_MAX_ENTRIES = 300;

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;
const EMAIL_ONLY = new RegExp(`^${EMAIL.source}$`);

function capitalize(word: string): string {
  return word ? word[0].toLocaleUpperCase("fr") + word.slice(1).toLocaleLowerCase("fr") : word;
}

/** « prenom.nom@ecole.example » → « Prenom Nom », à défaut de nom fourni. */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const words = local
    .split(/[._+-]+/)
    .filter((w) => /\p{L}/u.test(w))
    .map((w) => w.split(/(?<=\p{L})(?=\d)/u)[0])
    .map(capitalize);
  return words.join(" ").trim() || email;
}

function cleanName(raw: string): string {
  return raw
    .replace(/[<>"«»]/g, " ")
    .replace(/^[\s,;:|\t-]+|[\s,;:|\t-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function isEmail(value: string): boolean {
  return EMAIL_ONLY.test(value) && value.length <= 254;
}

/**
 * Formes acceptées, une personne par ligne ou séparées par « ; » :
 *   prenom.nom@ecole.example
 *   Prénom Nom <prenom.nom@ecole.example>
 *   Nom ; adresse     adresse ; Nom     (ou tabulation, comme depuis un tableur)
 * Les doublons sont retirés ; les lignes sans adresse lisible sont comptées.
 */
export function parseMemberList(text: string): { entries: ImportEntry[]; rejected: string[] } {
  const entries: ImportEntry[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();

  // Forme « Outlook » : plusieurs « Nom <adresse> » sur une même ligne, séparés par « ; ».
  const chunks = text
    .split(/\r?\n/)
    .flatMap((line) => (/<[^>]*@[^>]*>\s*[;,]/.test(line) ? line.split(/(?<=>)\s*[;,]\s*/) : [line]))
    .map((c) => c.trim())
    .filter((c) => c !== "");

  for (const chunk of chunks) {
    const match = EMAIL.exec(chunk);
    if (!match) {
      // Une ligne d'en-tête de tableur (« Nom », « Adresse »…) est ignorée sans bruit.
      if (!/^(nom|name|pr[ée]nom|adresse|e-?mail|courriel|display ?name)([\s;,\t|]|$)/i.test(chunk)) rejected.push(chunk.slice(0, 80));
      continue;
    }
    const email = match[0].toLowerCase();
    if (!isEmail(email)) {
      rejected.push(chunk.slice(0, 80));
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    const rest = cleanName(chunk.slice(0, match.index) + " " + chunk.slice(match.index + match[0].length));
    entries.push({ email, displayName: rest.length >= 2 ? rest : nameFromEmail(email) });
  }
  return { entries, rejected };
}
