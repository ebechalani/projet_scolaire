// Export Word modifiable (.docx).

import { AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import type { ExportBlock, ExportDocument } from "@/domain/export";
import { fitLogo, type ExportLogo } from "./image";

const FONT = "Calibri";

function runs(text: string, options: { bold?: boolean; size?: number; color?: string } = {}): TextRun[] {
  const lines = text.split("\n");
  return lines.map((line, i) => new TextRun({ text: line, break: i === 0 ? undefined : 1, font: FONT, ...options }));
}

function blockParagraphs(block: ExportBlock): Paragraph[] {
  switch (block.type) {
    case "heading":
      return [new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 }, children: runs(block.text, { bold: true, size: 26, color: "1F2937" }) })];
    case "paragraph":
      // Un paragraphe Word par alinéa : le texte reste facile à modifier.
      return block.text.split(/\n{2,}/).map((part) => new Paragraph({ spacing: { after: 160 }, children: runs(part, { size: 22 }) }));
    case "fields":
      return block.items.map(
        (item) =>
          new Paragraph({
            spacing: { after: 100 },
            children: [new TextRun({ text: `${item.label} : `, bold: true, font: FONT, size: 22 }), ...runs(item.value, { size: 22 })],
          }),
      );
    case "list":
      return block.items.map((item) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: runs(item, { size: 22 }) }));
  }
}

export async function renderDocx(doc: ExportDocument, logo: ExportLogo | null): Promise<Buffer> {
  const color = /^#[0-9a-f]{6}$/i.test(doc.school.brandColor) ? doc.school.brandColor.slice(1) : "1D4ED8";
  const children: Paragraph[] = [];

  if (logo) {
    const size = fitLogo(logo, 64, 200);
    children.push(new Paragraph({ children: [new ImageRun({ type: logo.type, data: logo.data, transformation: size, altText: { name: "Logo", description: `Logo — ${doc.school.name}`, title: "Logo" } })] }));
  }
  children.push(new Paragraph({ children: runs(doc.school.name, { bold: true, size: 30 }) }));
  const contact = [doc.school.address, doc.school.contact].filter(Boolean).join("\n");
  children.push(
    new Paragraph({
      spacing: { after: 240 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color, space: 6 } },
      children: contact ? runs(contact, { size: 18, color: "475569" }) : [],
    }),
  );
  if (doc.draftNotice) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        border: {
          top: { style: BorderStyle.DASHED, size: 8, color: "475569", space: 4 },
          bottom: { style: BorderStyle.DASHED, size: 8, color: "475569", space: 4 },
          left: { style: BorderStyle.DASHED, size: 8, color: "475569", space: 4 },
          right: { style: BorderStyle.DASHED, size: 8, color: "475569", space: 4 },
        },
        children: runs(doc.draftNotice, { bold: true, size: 22 }),
      }),
    );
  }
  children.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 240 }, children: runs(doc.dateLine, { size: 22 }) }));
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 240 }, children: runs(doc.title, { bold: true, size: 30, color: "0F172A" }) }));
  for (const block of doc.blocks) children.push(...blockParagraphs(block));

  const file = new Document({
    creator: doc.school.name,
    title: doc.title,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(file);
}
