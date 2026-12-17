// Règles métier du troisième lot, sans base de données.

import { describe, expect, it } from "vitest";
import { computeBudget } from "@/domain/budget";
import { normalizeChannels, publicationBlockers } from "@/domain/communication";
import { csvAmount, csvCell, toCsv } from "@/domain/csv";
import { buildReportExport } from "@/domain/export";
import { foldText, searchTerms } from "@/domain/recherche";
import { computeStats, currenciesOf, detailHeaders, detailRow, writeAnnualReport, type StatProject } from "@/domain/statistiques";
import { demoPng } from "@/server/demo/builder";
import { stripImageMetadata, UnreadableImage } from "@/server/media-clean";

const karim = { id: "t-karim", name: "Karim Haddad" };
const lea = { id: "t-lea", name: "Léa Martin" };

function project(overrides: Partial<StatProject> & { id: string }): StatProject {
  return {
    title: `Action ${overrides.id}`,
    actionType: "sortie",
    status: "validee",
    yearLabel: "2026-2027",
    startDate: "2026-11-19",
    endDate: "2026-11-19",
    organizer: karim,
    coorganizers: [],
    classNames: ["3e A"],
    levels: [{ id: "l-3", label: "3e" }],
    cycles: [{ id: "c-col", label: "Collège" }],
    disciplines: [],
    axes: [],
    paths: [],
    odd: [],
    formation: "aucune",
    headcount: 20,
    budgetStatus: "gratuit",
    budget: { totals: [], incomplete: false },
    realized: [],
    firstSubmittedAt: null,
    firstDecisionAt: null,
    review: null,
    archived: false,
    ...overrides,
  };
}

function costed(usdSchool: number, usdPerStudent: number, headcount: number) {
  return computeBudget(
    [
      { label: "Bus", amount: usdSchool, currency: "USD", basis: "global", payer: "etablissement" },
      { label: "Entrée", amount: usdPerStudent, currency: "USD", basis: "par_eleve", payer: "familles" },
    ],
    headcount,
  );
}

describe("statistiques", () => {
  it("compte une seule fois une action portée par deux enseignants", () => {
    const shared = project({ id: "p1", status: "realisee", coorganizers: [lea] });
    const stats = computeStats([shared, project({ id: "p2", organizer: lea, status: "deposee" }), shared]);
    expect(stats.proposed).toBe(2);
    expect(stats.validated).toBe(1);
    expect(stats.realized).toBe(1);
    expect(stats.pending).toBe(1);
    // Chaque enseignant voit l'action sur sa ligne, le total général ne change pas.
    expect(stats.byTeacher.find((l) => l.key === karim.id)).toMatchObject({ proposed: 1, realized: 1 });
    expect(stats.byTeacher.find((l) => l.key === lea.id)).toMatchObject({ proposed: 2, validated: 1, realized: 1 });
    expect(stats.byType).toEqual([{ key: "sortie", label: expect.any(String), proposed: 2, validated: 1, realized: 1 }]);
  });

  it("distingue proposées, validées et réalisées, sans compter refus et annulations dans les coûts", () => {
    const stats = computeStats([
      project({ id: "a", status: "realisee", budgetStatus: "chiffre", budget: costed(100, 10, 20), headcount: 20 }),
      project({ id: "b", status: "validee", budgetStatus: "chiffre", budget: costed(50, 0, 10) }),
      project({ id: "c", status: "deposee", budgetStatus: "chiffre", budget: costed(30, 0, 10) }),
      project({ id: "d", status: "refusee", budgetStatus: "chiffre", budget: costed(999, 0, 10) }),
      project({ id: "e", status: "annulee", budgetStatus: "chiffre", budget: costed(999, 0, 10) }),
      project({ id: "f", status: "validee", budgetStatus: "inconnu" }),
    ]);
    expect(stats).toMatchObject({ proposed: 6, validated: 3, realized: 1, pending: 1, refused: 1, cancelled: 1, headcountRealized: 20 });
    expect(stats.costs).toHaveLength(1);
    const usd = stats.costs[0];
    expect(usd.currency).toBe("USD");
    expect(usd.proposed).toEqual({ schoolCents: 18000, familiesCents: 20000, totalCents: 38000 });
    expect(usd.validated).toEqual({ schoolCents: 15000, familiesCents: 20000, totalCents: 35000 });
    expect(usd.realized).toEqual({ schoolCents: 10000, familiesCents: 20000, totalCents: 30000 });
    expect(stats.budget).toEqual({ free: 0, costed: 5, unknown: 1, incomplete: 0 });
  });

  it("ne mélange jamais deux devises", () => {
    const lbp = computeBudget([{ label: "Goûter", amount: 900000, currency: "LBP", basis: "global", payer: "etablissement" }], 10);
    const stats = computeStats([
      project({ id: "a", budgetStatus: "chiffre", budget: costed(100, 0, 10) }),
      project({ id: "b", budgetStatus: "chiffre", budget: lbp }),
    ]);
    expect(stats.costs.map((c) => [c.currency, c.validated.totalCents])).toEqual([
      ["LBP", 90000000],
      ["USD", 10000],
    ]);
  });

  it("calcule la durée entre le premier dépôt et la décision", () => {
    const at = (day: number, hour = 8) => new Date(Date.UTC(2026, 10, day, hour));
    const stats = computeStats([
      project({ id: "a", firstSubmittedAt: at(1), firstDecisionAt: at(3) }),
      project({ id: "b", firstSubmittedAt: at(1), firstDecisionAt: at(2, 20) }),
      project({ id: "c", firstSubmittedAt: at(1), firstDecisionAt: at(11) }),
      project({ id: "d", status: "deposee", firstSubmittedAt: at(1) }),
    ]);
    expect(stats.delay).toEqual({ count: 3, averageDays: 4.5, medianDays: 2, maxDays: 10 });
    expect(computeStats([project({ id: "x" })]).delay).toBeNull();
  });

  it("répartit par cycle, ODD et formation sans gonfler le total", () => {
    const stats = computeStats([
      project({
        id: "a",
        cycles: [{ id: "c-col", label: "Collège" }, { id: "c-lyc", label: "Lycée" }],
        odd: [14, 12, 14],
        formation: "suivie",
      }),
    ]);
    expect(stats.proposed).toBe(1);
    expect(stats.byCycle.map((l) => l.label).sort()).toEqual(["Collège", "Lycée"]);
    expect(stats.byOdd.map((l) => l.key)).toEqual(["12", "14"]);
    expect(stats.byFormation).toHaveLength(1);
  });
});

describe("export CSV", () => {
  it("produit un fichier lisible par Excel en français", () => {
    const csv = toCsv(["Intitulé", "Coût"], [["Sortie ; musée", 12.5], ['Dit "bonjour"', null]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe('\uFEFFIntitulé;Coût\r\n"Sortie ; musée";12,5\r\n"Dit ""bonjour""";\r\n');
    expect(csvAmount(123450)).toBe("1234,5");
    expect(csvAmount(10000)).toBe("100");
  });

  it("neutralise un texte qui serait lu comme une formule", () => {
    expect(csvCell("=HYPERLINK(\"http://exemple\")")).toBe("\"'=HYPERLINK(\"\"http://exemple\"\")\"");
    expect(csvCell("+33 1 00")).toBe("'+33 1 00");
    expect(csvCell("@commande")).toBe("'@commande");
    expect(csvCell("-5 degrés")).toBe("'-5 degrés");
    // Un nombre négatif reste un nombre.
    expect(csvCell(-5)).toBe("-5");
  });

  it("donne une colonne par devise dans le détail des fiches", () => {
    const projects = [
      project({ id: "a", status: "realisee", coorganizers: [lea], budgetStatus: "chiffre", budget: costed(150, 5, 27), headcount: 27, review: { participants: 25, hasIndicator: true } }),
      project({ id: "b" }),
    ];
    const currencies = currenciesOf(projects);
    expect(currencies).toEqual(["USD"]);
    const headers = detailHeaders(currencies);
    const row = detailRow(projects[0], currencies, () => "date");
    expect(row).toHaveLength(headers.length);
    const cell = (name: string) => row[headers.indexOf(name)];
    expect(cell("Coorganisateurs")).toBe("Léa Martin");
    expect(cell("Coût total (USD)")).toBe(285);
    expect(cell("Part des familles (USD)")).toBe(135);
    expect(cell("Réalisée")).toBe("Oui");
    expect(cell("Participants (bilan)")).toBe(25);
  });
});

describe("bilan annuel", () => {
  const stats = computeStats([
    project({ id: "a", status: "realisee", coorganizers: [lea], budgetStatus: "chiffre", budget: costed(150, 5, 27), headcount: 27, review: { participants: 25, hasIndicator: true } }),
    project({ id: "b", status: "validee" }),
    project({ id: "c", status: "refusee" }),
  ]);

  it("ne rédige que des phrases appuyées sur les chiffres calculés", () => {
    const report = writeAnnualReport({ schoolName: "Lycée des Cèdres", yearLabel: "2026-2027", stats, scope: "fiches accessibles", today: "2026-12-17" });
    const text = report.sections.flatMap((s) => s.paragraphs).join("\n");
    expect(report.title).toContain("2026-2027");
    expect(text).toContain("3 actions ont été proposées");
    expect(text).toContain("2 ont été validées, dont 1 réalisée");
    expect(text).toContain("1 a été refusée");
    expect(text).toMatch(/s'élève à 285\sUSD, dont 150\sUSD à la charge de l'établissement et 135\sUSD/);
    expect(text).toContain("25 élèves participants");
    expect(report.note).toContain("fiches accessibles");
    // Aucun montant inventé : tout nombre à décimales du texte est un montant calculé.
    expect(text).not.toMatch(/999/);
  });

  it("le dit simplement quand aucune fiche n'a été déposée", () => {
    const report = writeAnnualReport({ schoolName: "École", yearLabel: "2027-2028", stats: computeStats([]), scope: "fiches accessibles", today: "2026-12-17" });
    expect(report.sections).toHaveLength(1);
    expect(report.sections[0].paragraphs[0]).toContain("Aucune fiche action n'a été déposée");
  });

  it("se met en forme pour l'export Word et PDF", () => {
    const report = writeAnnualReport({ schoolName: "Lycée des Cèdres", yearLabel: "2026-2027", stats, scope: "fiches accessibles", today: "2026-12-17" });
    const doc = buildReportExport({ school: { name: "Lycée des Cèdres" } as never, title: report.title, sections: report.sections, note: report.note, today: "2026-12-17" });
    expect(doc.blocks.filter((b) => b.type === "heading").length).toBe(report.sections.length);
  });
});

describe("droits de diffusion", () => {
  it("bloque un support privé ou non autorisé pour l'un des canaux", () => {
    const media = [
      { filename: "releve.png", authorized: true, channels: ["site", "lettre"] as const },
      { filename: "groupe.png", authorized: false, channels: [] as const },
    ].map((m) => ({ ...m, channels: [...m.channels] }));
    expect(publicationBlockers(["site"], [media[0]])).toEqual([]);
    const blockers = publicationBlockers(["site", "reseaux"], media);
    expect(blockers).toHaveLength(2);
    expect(blockers[0]).toContain("releve.png");
    expect(blockers[0]).toContain("Réseaux sociaux");
    expect(blockers[1]).toContain("privé");
  });

  it("ne retient que les canaux connus", () => {
    expect(normalizeChannels(["presse", "site", "site", "telepathie"])).toEqual(["site", "presse"]);
  });
});

describe("recherche dans les archives", () => {
  it("ignore accents et majuscules", () => {
    expect(foldText("Musée des Sciences — Œuvres")).toBe("musee des sciences — oeuvres");
    expect(searchTerms("  Théâtre-Forum, 6e A à  ")).toEqual(["theatre", "forum", "6e"]);
    expect(searchTerms("a b c")).toEqual([]);
    expect(searchTerms("un deux trois quatre cinq six sept huit")).toHaveLength(6);
  });
});

describe("retrait des métadonnées des images", () => {
  function segment(marker: number, body: Buffer): Buffer {
    const head = Buffer.alloc(4);
    head.writeUInt16BE(0xff00 | marker, 0);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  }

  function exif(orientation: number): Buffer {
    // En-tête TIFF petit-boutiste, une entrée « orientation », puis un faux bloc GPS.
    const tiff = Buffer.alloc(26);
    tiff.write("II", 0, "latin1");
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(1, 8);
    tiff.writeUInt16LE(0x0112, 10);
    tiff.writeUInt16LE(3, 12);
    tiff.writeUInt32LE(1, 14);
    tiff.writeUInt16LE(orientation, 18);
    return segment(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, Buffer.from("GPS-33.8938N-35.5018E Appareil-Secret", "latin1")]));
  }

  function jpeg(parts: Buffer[], tail = Buffer.alloc(0)): Buffer {
    return Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
      ...parts,
      segment(0xdb, Buffer.alloc(65, 1)),
      segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
      Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]),
      Buffer.from([0xff, 0xd9]),
      tail,
    ]);
  }

  it("retire EXIF, XMP et commentaires d'un JPEG en gardant l'orientation et l'image", () => {
    const source = jpeg(
      [exif(6), segment(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Auteur-Secret</x:xmpmeta>", "latin1")), segment(0xfe, Buffer.from("Commentaire-Secret", "latin1"))],
      Buffer.from("VIDEO-ASSOCIEE-SECRETE", "latin1"),
    );
    const clean = stripImageMetadata(source, "jpeg");
    const text = clean.toString("latin1");
    for (const secret of ["GPS-33", "Appareil-Secret", "Auteur-Secret", "Commentaire-Secret", "VIDEO-ASSOCIEE"]) expect(text).not.toContain(secret);
    expect(text).toContain("JFIF");
    // Les données de l'image et sa fin sont intactes.
    expect(clean.includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]))).toBe(true);
    expect(clean.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    // L'orientation (6) est réécrite seule, dans un segment minimal.
    expect(clean.readUInt16BE(2)).toBe(0xffe1);
    expect(clean.subarray(0, 60).includes(Buffer.from([0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06]))).toBe(true);
    // Nettoyer deux fois ne change plus rien.
    expect(stripImageMetadata(clean, "jpeg")).toEqual(clean);
  });

  it("n'ajoute aucun segment quand l'orientation est normale ou absente", () => {
    expect(stripImageMetadata(jpeg([exif(1)]), "jpeg").toString("latin1")).not.toContain("Exif");
    expect(stripImageMetadata(jpeg([]), "jpeg").toString("latin1")).not.toContain("Exif");
  });

  it("retire les blocs de texte, de date et EXIF d'un PNG", () => {
    const source = demoPng([10, 20, 30], [
      { type: "tEXt", data: Buffer.from("Author\0Auteur-Secret", "latin1") },
      { type: "eXIf", data: Buffer.from("GPS-Secret", "latin1") },
      { type: "tIME", data: Buffer.alloc(7, 1) },
    ]);
    const clean = stripImageMetadata(Buffer.concat([source, Buffer.from("APRES-LA-FIN", "latin1")]), "png");
    const text = clean.toString("latin1");
    for (const secret of ["Auteur-Secret", "GPS-Secret", "tIME", "tEXt", "APRES-LA-FIN"]) expect(text).not.toContain(secret);
    expect(clean).toEqual(demoPng([10, 20, 30]));
  });

  it("refuse une image tronquée ou qui n'en est pas une", () => {
    const png = demoPng([1, 2, 3]);
    expect(() => stripImageMetadata(png.subarray(0, png.length - 20), "png")).toThrow(UnreadableImage);
    expect(() => stripImageMetadata(Buffer.from("pas une image du tout"), "jpeg")).toThrow(UnreadableImage);
    expect(() => stripImageMetadata(jpeg([]).subarray(0, 40), "jpeg")).toThrow(UnreadableImage);
  });
});
