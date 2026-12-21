// Dimensions d'un logo PNG ou JPEG, lues dans l'en-tête du fichier.

export type ExportLogo = { data: Buffer; type: "png" | "jpg"; width: number; height: number };

function pngSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 24 || data.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

function jpegSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) return null;
    const marker = data[offset + 1];
    const length = data.readUInt16BE(offset + 2);
    // SOF0 à SOF15, hors DHT (C4), JPG (C8) et DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

/**
 * Prépare le logo pour un export. Les formats que Word et PDF ne savent pas
 * intégrer (WebP) sont ignorés : l'en-tête garde alors le nom de l'établissement.
 */
export function prepareLogo(logo: { data: Buffer; mime: string } | null): ExportLogo | null {
  if (!logo) return null;
  const type = logo.mime === "image/png" ? "png" : logo.mime === "image/jpeg" ? "jpg" : null;
  if (!type) return null;
  const size = type === "png" ? pngSize(logo.data) : jpegSize(logo.data);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  return { data: logo.data, type, ...size };
}

/** Taille d'affichage : hauteur fixée, largeur bornée, proportions conservées. */
export function fitLogo(logo: ExportLogo, maxHeight: number, maxWidth: number): { width: number; height: number } {
  const ratio = Math.min(maxHeight / logo.height, maxWidth / logo.width);
  return { width: Math.round(logo.width * ratio), height: Math.round(logo.height * ratio) };
}

/**
 * Place des logos dans l'en-tête : le logo de l'établissement à gauche, le
 * second à droite. Le troisième va au centre quand les deux autres côtés sont
 * pris, sinon il occupe le côté resté libre à droite.
 */
export function headerLogos(
  logo: ExportLogo | null,
  partnerLogo: ExportLogo | null,
  thirdLogo: ExportLogo | null,
): { left: ExportLogo | null; center: ExportLogo | null; right: ExportLogo | null } {
  if (partnerLogo && thirdLogo) return { left: logo, center: thirdLogo, right: partnerLogo };
  return { left: logo, center: null, right: partnerLogo ?? thirdLogo };
}
