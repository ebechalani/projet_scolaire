// Recherche par mots-clés : comparaison sans accents ni majuscules.

/** Même transformation que la fonction SQL « app.fold ». */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

/** Mots-clés d'une recherche : six au plus, deux caractères au moins, sans doublon. */
export function searchTerms(query: string): string[] {
  const terms = foldText(query)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  return [...new Set(terms)].slice(0, 6);
}
