// Export PDF (format A4), avec l'en-tête et le logo de l'établissement.

import PDFDocument from "pdfkit";
import type { ExportBlock, ExportCell, ExportDocument, ExportFormGroup } from "@/domain/export";
import { fitLogo, headerLogos, type ExportLogo } from "./image";

type Pdf = PDFKit.PDFDocument;

const INK = "#0f172a";
const MUTED = "#475569";
const LINE = "#334155";
const PAD = 5;

/**
 * Les polices standard du PDF ne couvrent que l'alphabet latin occidental.
 * Les quelques signes typographiques hors de ce jeu sont remplacés par un
 * équivalent lisible plutôt que par un caractère manquant.
 */
function latin(text: string): string {
  return text
    .replace(/[   ]/g, " ")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/[✓✔]/g, "v")
    .replace(/☒/g, "[X]")
    .replace(/☐/g, "[   ]")
    .replace(/[^\u0000-ÿŒœŠšŸŽž–—‘’‚“”„†‡•…‰‹›€™]/g, "?");
}

const top = (pdf: Pdf) => pdf.page.margins.top;
const bottom = (pdf: Pdf) => pdf.page.height - pdf.page.margins.bottom;
const contentWidth = (pdf: Pdf) => pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;

/** Passe à la page suivante si la hauteur demandée ne tient plus. */
function ensure(pdf: Pdf, height: number): void {
  if (pdf.y + height > bottom(pdf)) {
    pdf.addPage();
    pdf.y = top(pdf);
  }
  pdf.x = pdf.page.margins.left;
}

function box(pdf: Pdf, x: number, y: number, width: number, height: number): void {
  pdf.rect(x, y, width, height).lineWidth(0.7).strokeColor(LINE).stroke();
}

/** Plus long début de `text` (coupé entre deux mots) qui tient dans la hauteur donnée. */
function fitPrefix(pdf: Pdf, text: string, width: number, maxHeight: number): [string, string] {
  const tokens = text.split(/(\s+)/);
  let low = 1;
  let high = tokens.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (pdf.heightOfString(tokens.slice(0, middle).join(""), { width, lineGap: 2 }) <= maxHeight) low = middle;
    else high = middle - 1;
  }
  return [tokens.slice(0, low).join("").trimEnd(), tokens.slice(low).join("").trimStart()];
}

/** Formulaire : libellé de groupe vertical, rubrique, réponse. */
function renderForm(pdf: Pdf, groups: ExportFormGroup[]): void {
  const left = pdf.page.margins.left;
  const width = contentWidth(pdf);
  const band = 24;
  const labelWidth = Math.round(width * 0.3);
  const pageHeight = bottom(pdf) - top(pdf);

  for (const group of groups) {
    const banded = group.label !== null;
    const labelX = banded ? left + band : left;
    const labelW = banded ? labelWidth : labelWidth + band;
    const valueX = labelX + labelW;
    const valueW = left + width - valueX;
    let segmentStart = pdf.y;

    const closeBand = () => {
      if (!banded) return;
      const height = pdf.y - segmentStart;
      if (height <= 0) return;
      box(pdf, left, segmentStart, band, height);
      pdf.font("Helvetica-Bold").fontSize(10).fillColor(INK);
      let text = latin(group.label ?? "");
      while (text.length > 1 && pdf.widthOfString(text) > height - 8) text = `${text.slice(0, -2).trimEnd()}…`;
      // Segment trop court pour un libellé lisible : la bande reste vide.
      if (text.length < 5 || pdf.widthOfString(text) > height - 8) return;
      const cx = left + band / 2;
      const cy = segmentStart + height / 2;
      // L'écriture du libellé déplace le curseur : il est remis en place ensuite.
      const resume = pdf.y;
      pdf.save();
      pdf.rotate(-90, { origin: [cx, cy] });
      pdf.text(text, cx - height / 2, cy - 4, { width: height, align: "center", lineBreak: false });
      pdf.restore();
      pdf.x = left;
      pdf.y = resume;
    };

    const measure = (label: string, value: string) => {
      const labelH = pdf.font("Helvetica").fontSize(11).heightOfString(label, { width: labelW - 2 * PAD, lineGap: 2 });
      const valueH = pdf.font("Helvetica").fontSize(10).heightOfString(value, { width: valueW - 2 * PAD, lineGap: 2 });
      return Math.max(22, Math.max(labelH, valueH) + 2 * PAD);
    };

    const drawRow = (label: string, value: string, height: number) => {
      const y = pdf.y;
      box(pdf, labelX, y, labelW, height);
      box(pdf, valueX, y, valueW, height);
      pdf.font("Helvetica").fontSize(11).fillColor(INK).text(label, labelX + PAD, y + PAD, { width: labelW - 2 * PAD, lineGap: 2 });
      pdf.font("Helvetica").fontSize(10).fillColor(INK).text(value, valueX + PAD, y + PAD, { width: valueW - 2 * PAD, lineGap: 2 });
      pdf.x = left;
      pdf.y = y + height;
    };

    for (const row of group.rows) {
      let label = latin(row.label);
      let value = latin(row.value);
      // Une réponse plus haute qu'une page est répartie sur plusieurs lignes « (suite) ».
      while (measure(label, value) > pageHeight) {
        if (bottom(pdf) - pdf.y < 140) {
          closeBand();
          pdf.addPage();
          pdf.y = top(pdf);
          segmentStart = pdf.y;
        }
        pdf.font("Helvetica").fontSize(10);
        const [head, rest] = fitPrefix(pdf, value, valueW - 2 * PAD, bottom(pdf) - pdf.y - 2 * PAD);
        drawRow(label, head, bottom(pdf) - pdf.y);
        closeBand();
        pdf.addPage();
        pdf.y = top(pdf);
        segmentStart = pdf.y;
        label = latin(`${row.label} (suite)`);
        value = rest;
      }
      const height = measure(label, value);
      if (pdf.y + height > bottom(pdf)) {
        closeBand();
        pdf.addPage();
        pdf.y = top(pdf);
        segmentStart = pdf.y;
      }
      drawRow(label, value, height);
    }
    closeBand();
  }
  pdf.x = left;
  pdf.y += 6;
}

function renderGrid(pdf: Pdf, block: Extract<ExportBlock, { type: "grid" }>): void {
  const left = pdf.page.margins.left;
  const width = contentWidth(pdf);
  const total = block.widths.reduce((sum, part) => sum + part, 0);
  const columns = block.widths.map((part) => (width * part) / total);
  const pageHeight = bottom(pdf) - top(pdf);

  const cellHeight = (cell: ExportCell, cellWidth: number) => {
    let height = 0;
    if (cell.title) height += pdf.font("Helvetica-Bold").fontSize(11).heightOfString(latin(cell.title), { width: cellWidth - 2 * PAD, lineGap: 2 }) + 8;
    if (cell.text) height += pdf.font(cell.bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).heightOfString(latin(cell.text), { width: cellWidth - 2 * PAD, lineGap: 2, paragraphGap: cell.title ? 7 : 0 });
    return height + 2 * PAD;
  };

  const layout = (row: (typeof block.rows)[number]) => {
    const cells: { cell: ExportCell; x: number; width: number }[] = [];
    let column = 0;
    let x = left;
    for (const cell of row.cells) {
      const span = cell.span ?? 1;
      const cellWidth = columns.slice(column, column + span).reduce((sum, w) => sum + w, 0);
      cells.push({ cell, x, width: cellWidth });
      x += cellWidth;
      column += span;
    }
    return { cells, height: Math.max(row.minHeight ?? 20, ...cells.map((c) => cellHeight(c.cell, c.width))) };
  };
  const rows = block.rows.map(layout);
  const whole = rows.reduce((sum, row) => sum + row.height, 0);
  if (block.keepTogether && whole <= pageHeight) ensure(pdf, whole);

  for (const { cells, height } of rows) {
    if (height > pageHeight) {
      // Cas extrême (remarque très longue) : le texte s'écoule hors tableau plutôt que d'être tronqué.
      for (const { cell } of cells) {
        const text = [cell.title, cell.text].filter(Boolean).join("\n");
        if (text) pdf.font(cell.bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor(INK).text(latin(text), left, pdf.y, { width, lineGap: 2 }).moveDown(0.4);
      }
      continue;
    }
    ensure(pdf, height);
    const y = pdf.y;
    for (const { cell, x: cellX, width: cellWidth } of cells) {
      box(pdf, cellX, y, cellWidth, height);
      const align = cell.align === "center" ? "center" : "left";
      let textY = y + PAD;
      if (cell.title) {
        pdf.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(latin(cell.title), cellX + PAD, textY, { width: cellWidth - 2 * PAD, lineGap: 2, align });
        textY = pdf.y + 8;
      }
      if (cell.text) {
        pdf.font(cell.bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor(INK).text(latin(cell.text), cellX + PAD, textY, { width: cellWidth - 2 * PAD, lineGap: 2, paragraphGap: cell.title ? 7 : 0, align });
      }
    }
    pdf.x = left;
    pdf.y = y + height;
  }
  pdf.y += 6;
}

function renderBlock(pdf: Pdf, block: ExportBlock): void {
  const left = pdf.page.margins.left;
  const width = contentWidth(pdf);
  switch (block.type) {
    case "heading":
      // Un titre ne reste jamais seul en bas de page.
      ensure(pdf, 90);
      pdf.moveDown(0.8).font("Helvetica-Bold").fontSize(13).fillColor("#1f2937").text(latin(block.text), left, pdf.y, { width }).moveDown(0.3);
      break;
    case "paragraph":
      pdf.font("Helvetica").fontSize(11).fillColor(INK).text(latin(block.text), left, pdf.y, { width, lineGap: 3 }).moveDown(0.5);
      break;
    case "note":
      ensure(pdf, 24);
      pdf.font("Helvetica-Oblique").fontSize(9).fillColor(MUTED).text(latin(block.text), left, pdf.y, { width, lineGap: 2 }).moveDown(0.6);
      break;
    case "fields":
      for (const item of block.items) {
        pdf.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(latin(`${item.label} : `), left, pdf.y, { width, continued: true, lineGap: 2 });
        pdf.font("Helvetica").text(latin(item.value), { lineGap: 2 }).moveDown(0.25);
      }
      break;
    case "list":
      pdf.font("Helvetica").fontSize(11).fillColor(INK);
      for (const item of block.items) pdf.text(latin(`• ${item}`), left, pdf.y, { width, lineGap: 2, indent: 8 });
      pdf.moveDown(0.4);
      break;
    case "form":
      renderForm(pdf, block.groups);
      break;
    case "grid":
      renderGrid(pdf, block);
      break;
  }
}

export function renderPdf(
  doc: ExportDocument,
  logo: ExportLogo | null,
  partnerLogo: ExportLogo | null = null,
  thirdLogo: ExportLogo | null = null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", margin: 56, info: { Title: latin(doc.metaTitle ?? doc.title), Author: latin(doc.school.name) } });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const left = pdf.page.margins.left;
    const width = contentWidth(pdf);
    const brand = /^#[0-9a-f]{6}$/i.test(doc.school.brandColor) ? doc.school.brandColor : "#1d4ed8";

    const slots = headerLogos(logo, partnerLogo, thirdLogo);
    let textLeft = left;
    const headerTop = pdf.y;
    let logoBottom = headerTop;
    if (slots.left) {
      const size = fitLogo(slots.left, 48, 150);
      pdf.image(slots.left.data, left, headerTop, { width: size.width, height: size.height });
      textLeft = left + size.width + 14;
      logoBottom = headerTop + size.height;
    }
    // Second logo (réseau, partenaire) à droite, comme sur l'en-tête papier.
    let textRight = left + width;
    if (slots.right) {
      const size = fitLogo(slots.right, 48, slots.center ? 150 : 190);
      pdf.image(slots.right.data, left + width - size.width, headerTop, { width: size.width, height: size.height });
      textRight = left + width - size.width - 14;
      logoBottom = Math.max(logoBottom, headerTop + size.height);
    }
    let textTop = headerTop;
    if (slots.center) {
      // Trois logos sur une ligne : le nom de l'établissement passe en dessous, sur toute la largeur.
      const size = fitLogo(slots.center, 48, 150);
      pdf.image(slots.center.data, left + (width - size.width) / 2, headerTop, { width: size.width, height: size.height });
      logoBottom = Math.max(logoBottom, headerTop + size.height);
      textLeft = left;
      textRight = left + width;
      textTop = logoBottom + 8;
    }
    const textWidth = Math.max(120, textRight - textLeft);
    pdf.font("Helvetica-Bold").fontSize(16).fillColor(INK).text(latin(doc.school.name), textLeft, textTop, { width: textWidth });
    const contact = [doc.school.address, doc.school.contact].filter(Boolean).join("\n");
    if (contact) pdf.font("Helvetica").fontSize(9).fillColor(MUTED).text(latin(contact), textLeft, pdf.y, { width: textWidth });
    const ruleY = Math.max(pdf.y, logoBottom) + 8;
    pdf.moveTo(left, ruleY).lineTo(left + width, ruleY).lineWidth(1.5).strokeColor(brand).stroke();
    pdf.x = left;
    pdf.y = ruleY + 16;

    if (doc.draftNotice) {
      const notice = latin(doc.draftNotice);
      pdf.font("Helvetica-Bold").fontSize(11);
      const height = pdf.heightOfString(notice, { width: width - 16, align: "center" }) + 12;
      const y = pdf.y;
      pdf.rect(left, y, width, height).dash(4, { space: 3 }).lineWidth(1).strokeColor(MUTED).stroke().undash();
      pdf.fillColor(INK).text(notice, left + 8, y + 6, { width: width - 16, align: "center" });
      pdf.x = left;
      pdf.y = y + height + 14;
    }

    if (doc.titleBoxed) {
      // Présentation du formulaire papier : année scolaire centrée, titre encadré.
      if (doc.overline) pdf.font("Helvetica-BoldOblique").fontSize(12).fillColor(INK).text(latin(doc.overline), left, pdf.y, { width, align: "center" }).moveDown(0.8);
      const title = latin(doc.title);
      pdf.font("Helvetica-Bold").fontSize(15);
      const boxWidth = Math.min(width, pdf.widthOfString(title) + 36);
      const boxHeight = 28;
      const y = pdf.y;
      pdf.rect(left + (width - boxWidth) / 2, y, boxWidth, boxHeight).lineWidth(1.2).fillAndStroke("#fff200", INK);
      pdf.fillColor(INK).text(title, left, y + 8, { width, align: "center", lineBreak: false });
      pdf.x = left;
      pdf.y = y + boxHeight + 8;
      pdf.font("Helvetica").fontSize(9).fillColor(MUTED).text(latin(doc.dateLine), left, pdf.y, { width, align: "center" }).moveDown(1);
    } else {
      pdf.font("Helvetica").fontSize(11).fillColor(INK).text(latin(doc.dateLine), left, pdf.y, { width, align: "right" }).moveDown(1);
      pdf.font("Helvetica-Bold").fontSize(15).text(latin(doc.title), left, pdf.y, { width }).moveDown(0.8);
    }
    for (const block of doc.blocks) renderBlock(pdf, block);
    pdf.end();
  });
}
