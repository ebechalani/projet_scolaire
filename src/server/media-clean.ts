// Nettoyage des images déposées dans la médiathèque : les métadonnées (lieu de
// la prise de vue, appareil, auteur, commentaires) sont retirées avant tout
// enregistrement. Seule l'orientation de l'image est conservée.

export class UnreadableImage extends Error {
  constructor() {
    super("Image illisible.");
    this.name = "UnreadableImage";
  }
}

/** Orientation EXIF (1 à 8) lue dans un segment APP1, ou null. */
function exifOrientation(segment: Buffer): number | null {
  // segment : FF E1, longueur (2), « Exif\0\0 », puis l'en-tête TIFF.
  if (segment.length < 18 || segment.subarray(4, 10).toString("latin1") !== "Exif\0\0") return null;
  const tiff = segment.subarray(10);
  const order = tiff.subarray(0, 2).toString("latin1");
  if (order !== "II" && order !== "MM") return null;
  const little = order === "II";
  const u16 = (o: number) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (little ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  try {
    if (u16(2) !== 42) return null;
    const ifd = u32(4);
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (u16(entry) === 0x0112 && u16(entry + 2) === 3) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Segment APP1 minimal ne contenant que l'orientation. */
function orientationSegment(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // position du premier répertoire
  tiff.writeUInt16BE(1, 8); // une seule entrée
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // type SHORT
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  tiff.writeUInt32BE(0, 22); // pas de répertoire suivant
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

function keepJpegSegment(marker: number, segment: Buffer): boolean {
  if (marker === 0xfe) return false; // commentaire
  if (marker < 0xe0 || marker > 0xef) return true; // tables, en-têtes d'image, etc.
  if (marker === 0xe0) return true; // JFIF
  if (marker === 0xee) return true; // Adobe : nécessaire au rendu des couleurs
  // Profil de couleurs : conservé. Tout le reste (EXIF, XMP, IPTC, MPF…) est retiré.
  return marker === 0xe2 && segment.subarray(4, 16).toString("latin1") === "ICC_PROFILE\0";
}

function cleanJpeg(data: Buffer): Buffer {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) throw new UnreadableImage();
  const kept: Buffer[] = [];
  let orientation: number | null = null;
  let pos = 2;
  let ended = false;
  while (pos + 1 < data.length) {
    if (data[pos] !== 0xff) throw new UnreadableImage();
    while (pos + 1 < data.length && data[pos + 1] === 0xff) pos++; // octets de remplissage
    const marker = data[pos + 1];
    if (marker === 0xd9) {
      ended = true; // fin de l'image : ce qui suit (vidéo associée, etc.) est abandonné
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(data.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (pos + 4 > data.length) throw new UnreadableImage();
    const length = data.readUInt16BE(pos + 2);
    const end = pos + 2 + length;
    if (length < 2 || end > data.length) throw new UnreadableImage();
    const segment = data.subarray(pos, end);
    if (marker === 0xe1 && orientation === null) orientation = exifOrientation(segment);
    if (keepJpegSegment(marker, segment)) kept.push(segment);
    pos = end;
    if (marker === 0xda) {
      // Données compressées : jusqu'au prochain vrai marqueur.
      const start = pos;
      while (pos + 1 < data.length) {
        if (data[pos] === 0xff) {
          const next = data[pos + 1];
          if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        }
        pos++;
      }
      kept.push(data.subarray(start, pos));
    }
  }
  if (!ended) throw new UnreadableImage();
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...(orientation !== null && orientation !== 1 ? [orientationSegment(orientation)] : []),
    ...kept,
    Buffer.from([0xff, 0xd9]),
  ]);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Blocs nécessaires à l'affichage ; les blocs de texte, de date et EXIF sont retirés. */
const PNG_KEPT = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "cICP", "acTL", "fcTL", "fdAT"]);

function cleanPng(data: Buffer): Buffer {
  if (data.length < 20 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) throw new UnreadableImage();
  const kept: Buffer[] = [PNG_SIGNATURE];
  let pos = 8;
  let ended = false;
  while (pos + 12 <= data.length) {
    const length = data.readUInt32BE(pos);
    const type = data.subarray(pos + 4, pos + 8).toString("latin1");
    const end = pos + 12 + length;
    if (end > data.length) throw new UnreadableImage();
    if (PNG_KEPT.has(type)) kept.push(data.subarray(pos, end));
    pos = end;
    if (type === "IEND") {
      ended = true;
      break;
    }
  }
  if (!ended) throw new UnreadableImage();
  return Buffer.concat(kept);
}

/** Renvoie l'image sans ses métadonnées. Lève `UnreadableImage` si le fichier est abîmé. */
export function stripImageMetadata(data: Buffer, format: "jpeg" | "png"): Buffer {
  return format === "jpeg" ? cleanJpeg(data) : cleanPng(data);
}
