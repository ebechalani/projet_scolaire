// Export CSV lisible par Excel (version française) : UTF-8 avec indicateur
// d'ordre des octets, point-virgule comme séparateur, virgule décimale.

export type CsvValue = string | number | null | undefined;

/** Montant en centimes → « 1234,5 » (sans séparateur de milliers). */
export function csvAmount(cents: number): string {
  return (cents / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
}

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "number" ? String(value).replace(".", ",") : value;
  // Un texte commençant par =, +, - ou @ serait exécuté comme une formule par le tableur.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(";"));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
