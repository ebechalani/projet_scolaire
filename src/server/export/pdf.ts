// Export PDF (format A4), avec l'en-tête et le logo de l'établissement.

import PDFDocument from "pdfkit";
import type { ExportBlock, ExportDocument } from "@/domain/export";
import { fitLogo, type ExportLogo } from "./image";

/**
 * Les polices standard du PDF ne couvrent que l'alphabet latin occidental.
 * Les quelques signes typographiques hors de ce jeu sont remplacés par un
 * équivalent lisible plutôt que par un caractère manquant.
 */
function latin(text: string): string {
  return text
    .replace(/[   ]/g, " ")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/[✓✔]/g, "v")
    .replace(/[^\u0000-ÿŒœŠšŸŽž–—‘’‚“”„†‡•…‰‹›€™]/g, "?");
}

function renderBlock(pdf: PDFKit.PDFDocument, block: ExportBlock): void {
  switch (block.type) {
    case "heading":
      pdf.moveDown(0.8).font("Helvetica-Bold").fontSize(13).fillColor("#1f2937").text(latin(block.text)).moveDown(0.3);
      break;
    case "paragraph":
      pdf.font("Helvetica").fontSize(11).fillColor("#0f172a").text(latin(block.text), { lineGap: 3 }).moveDown(0.5);
      break;
    case "fields":
      for (const item of block.items) {
        pdf.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a").text(latin(`${item.label} : `), { continued: true, lineGap: 2 });
        pdf.font("Helvetica").text(latin(item.value), { lineGap: 2 }).moveDown(0.25);
      }
      break;
    case "list":
      pdf.font("Helvetica").fontSize(11).fillColor("#0f172a");
      for (const item of block.items) pdf.text(latin(`• ${item}`), { lineGap: 2, indent: 8 });
      pdf.moveDown(0.4);
      break;
  }
}

export function renderPdf(doc: ExportDocument, logo: ExportLogo | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", margin: 56, info: { Title: latin(doc.title), Author: latin(doc.school.name) } });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const left = pdf.page.margins.left;
    const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
    const brand = /^#[0-9a-f]{6}$/i.test(doc.school.brandColor) ? doc.school.brandColor : "#1d4ed8";

    let textLeft = left;
    const top = pdf.y;
    let logoBottom = top;
    if (logo) {
      const size = fitLogo(logo, 48, 150);
      pdf.image(logo.data, left, top, { width: size.width, height: size.height });
      textLeft = left + size.width + 14;
      logoBottom = top + size.height;
    }
    pdf.font("Helvetica-Bold").fontSize(16).fillColor("#0f172a").text(latin(doc.school.name), textLeft, top, { width: width - (textLeft - left) });
    const contact = [doc.school.address, doc.school.contact].filter(Boolean).join("\n");
    if (contact) pdf.font("Helvetica").fontSize(9).fillColor("#475569").text(latin(contact), textLeft, pdf.y, { width: width - (textLeft - left) });
    const ruleY = Math.max(pdf.y, logoBottom) + 8;
    pdf.moveTo(left, ruleY).lineTo(left + width, ruleY).lineWidth(1.5).strokeColor(brand).stroke();
    pdf.x = left;
    pdf.y = ruleY + 16;

    if (doc.draftNotice) {
      const notice = latin(doc.draftNotice);
      pdf.font("Helvetica-Bold").fontSize(11);
      const height = pdf.heightOfString(notice, { width: width - 16, align: "center" }) + 12;
      const y = pdf.y;
      pdf.rect(left, y, width, height).dash(4, { space: 3 }).lineWidth(1).strokeColor("#475569").stroke().undash();
      pdf.fillColor("#0f172a").text(notice, left + 8, y + 6, { width: width - 16, align: "center" });
      pdf.x = left;
      pdf.y = y + height + 14;
    }

    pdf.font("Helvetica").fontSize(11).fillColor("#0f172a").text(latin(doc.dateLine), left, pdf.y, { width, align: "right" }).moveDown(1);
    pdf.font("Helvetica-Bold").fontSize(15).text(latin(doc.title), left, pdf.y, { width }).moveDown(0.8);
    for (const block of doc.blocks) renderBlock(pdf, block);
    pdf.end();
  });
}
