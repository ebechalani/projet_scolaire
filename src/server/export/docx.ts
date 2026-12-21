// Export Word modifiable (.docx).

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  HeightRule,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableBorders,
  TableCell,
  TableLayoutType,
  TableRow,
  TextDirection,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import type { ExportBlock, ExportCell, ExportDocument, ExportFormGroup } from "@/domain/export";
import { fitLogo, headerLogos, type ExportLogo } from "./image";

const FONT = "Calibri";
const MARGIN = 1134;
/** Largeur utile d'une page A4, en vingtièmes de point. */
const CONTENT_WIDTH = 11906 - 2 * MARGIN;
const CELL_MARGINS = { top: 70, bottom: 70, left: 110, right: 110 };

type RunOptions = { bold?: boolean; italics?: boolean; size?: number; color?: string };

function runs(text: string, options: RunOptions = {}): TextRun[] {
  const lines = text.split("\n");
  return lines.map((line, i) => new TextRun({ text: line, break: i === 0 ? undefined : 1, font: FONT, ...options }));
}

/** Répartit la largeur utile entre les colonnes, sans perdre un vingtième de point. */
function columnWidths(parts: number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0);
  const widths = parts.map((part) => Math.floor((CONTENT_WIDTH * part) / total));
  widths[widths.length - 1] += CONTENT_WIDTH - widths.reduce((sum, width) => sum + width, 0);
  return widths;
}

function table(widths: number[], rows: TableRow[]): Table {
  return new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows });
}

/** Formulaire : libellé de groupe vertical, rubrique, réponse. */
function formTable(groups: ExportFormGroup[]): Table {
  const widths = columnWidths([0.07, 0.3, 0.63]);
  const rows: TableRow[] = [];
  for (const group of groups) {
    group.rows.forEach((row, index) => {
      const cells: TableCell[] = [];
      if (group.label !== null && index === 0) {
        cells.push(
          new TableCell({
            rowSpan: group.rows.length,
            width: { size: widths[0], type: WidthType.DXA },
            textDirection: TextDirection.BOTTOM_TO_TOP_LEFT_TO_RIGHT,
            verticalAlign: VerticalAlign.CENTER,
            margins: CELL_MARGINS,
            children: [new Paragraph({ alignment: AlignmentType.CENTER, children: runs(group.label, { bold: true, size: 22 }) })],
          }),
        );
      }
      cells.push(
        new TableCell({
          columnSpan: group.label === null ? 2 : undefined,
          width: { size: group.label === null ? widths[0] + widths[1] : widths[1], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          margins: CELL_MARGINS,
          children: [new Paragraph({ children: runs(row.label, { size: 22 }) })],
        }),
        new TableCell({
          width: { size: widths[2], type: WidthType.DXA },
          margins: CELL_MARGINS,
          children: row.value.split(/\n{2,}/).map((part) => new Paragraph({ spacing: { after: 40 }, children: runs(part, { size: 20 }) })),
        }),
      );
      rows.push(new TableRow({ children: cells }));
    });
  }
  return table(widths, rows);
}

function gridCell(cell: ExportCell, width: number, keepNext: boolean): TableCell {
  const alignment = cell.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;
  const children: Paragraph[] = [];
  if (cell.title) children.push(new Paragraph({ alignment, keepNext, spacing: { after: 120 }, children: runs(cell.title, { bold: true, size: 22 }) }));
  // Dans une case de visa, chaque ligne (« Validé », « Signature »…) reste un paragraphe distinct, facile à compléter.
  const lines = cell.title ? cell.text.split("\n") : [cell.text];
  for (const line of lines) children.push(new Paragraph({ alignment, keepNext, spacing: { after: cell.title ? 120 : 0 }, children: runs(line, { bold: cell.bold, size: 20 }) }));
  return new TableCell({ columnSpan: cell.span, width: { size: width, type: WidthType.DXA }, margins: CELL_MARGINS, children });
}

function gridTable(block: Extract<ExportBlock, { type: "grid" }>): Table {
  const widths = columnWidths(block.widths);
  const rows = block.rows.map((row, index) => {
    // « Lignes solidaires » de Word : chaque ligne reste avec la suivante.
    const keepNext = Boolean(block.keepTogether) && index < block.rows.length - 1;
    let column = 0;
    const cells = row.cells.map((cell) => {
      const span = cell.span ?? 1;
      const width = widths.slice(column, column + span).reduce((sum, w) => sum + w, 0);
      column += span;
      return gridCell(cell, width, keepNext);
    });
    return new TableRow({
      cantSplit: true,
      height: row.minHeight ? { value: row.minHeight * 20, rule: HeightRule.ATLEAST } : undefined,
      children: cells,
    });
  });
  return table(widths, rows);
}

function blockElements(block: ExportBlock): (Paragraph | Table)[] {
  switch (block.type) {
    case "heading":
      return [new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 280, after: 120 }, children: runs(block.text, { bold: true, size: 26, color: "1F2937" }) })];
    case "paragraph":
      // Un paragraphe Word par alinéa : le texte reste facile à modifier.
      return block.text.split(/\n{2,}/).map((part) => new Paragraph({ spacing: { after: 160 }, children: runs(part, { size: 22 }) }));
    case "note":
      return [new Paragraph({ spacing: { before: 80, after: 160 }, children: runs(block.text, { italics: true, size: 18, color: "475569" }) })];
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
    case "form":
      return [formTable(block.groups)];
    case "grid":
      return [gridTable(block)];
  }
}

function logoRun(logo: ExportLogo, maxHeight: number, maxWidth: number, description: string): ImageRun {
  return new ImageRun({ type: logo.type, data: logo.data, transformation: fitLogo(logo, maxHeight, maxWidth), altText: { name: "Logo", description, title: "Logo" } });
}

export async function renderDocx(
  doc: ExportDocument,
  logo: ExportLogo | null,
  partnerLogo: ExportLogo | null = null,
  thirdLogo: ExportLogo | null = null,
): Promise<Buffer> {
  const color = /^#[0-9a-f]{6}$/i.test(doc.school.brandColor) ? doc.school.brandColor.slice(1) : "1D4ED8";
  const children: (Paragraph | Table)[] = [];

  const slots = headerLogos(logo, partnerLogo, thirdLogo);
  if (slots.right || slots.center) {
    // Logos face à face, comme sur l'en-tête papier : tableau sans bordure, deux ou trois colonnes.
    const cells: { logo: ExportLogo | null; alignment: (typeof AlignmentType)[keyof typeof AlignmentType]; description: string; maxWidth: number }[] = [
      { logo: slots.left, alignment: AlignmentType.LEFT, description: `Logo — ${doc.school.name}`, maxWidth: slots.center ? 180 : 200 },
      ...(slots.center ? [{ logo: slots.center, alignment: AlignmentType.CENTER, description: "Troisième logo de l'en-tête", maxWidth: 180 }] : []),
      { logo: slots.right, alignment: AlignmentType.RIGHT, description: partnerLogo ? "Second logo de l'en-tête" : "Troisième logo de l'en-tête", maxWidth: slots.center ? 180 : 240 },
    ];
    const widths = columnWidths(cells.map(() => 1 / cells.length));
    children.push(
      new Table({
        width: { size: CONTENT_WIDTH, type: WidthType.DXA },
        columnWidths: widths,
        layout: TableLayoutType.FIXED,
        borders: TableBorders.NONE,
        rows: [
          new TableRow({
            children: cells.map(
              (cell, i) =>
                new TableCell({
                  width: { size: widths[i], type: WidthType.DXA },
                  verticalAlign: VerticalAlign.CENTER,
                  children: [new Paragraph({ alignment: cell.alignment, children: cell.logo ? [logoRun(cell.logo, 64, cell.maxWidth, cell.description)] : [] })],
                }),
            ),
          }),
        ],
      }),
    );
  } else if (logo) {
    children.push(new Paragraph({ children: [logoRun(logo, 64, 200, `Logo — ${doc.school.name}`)] }));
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
  if (doc.titleBoxed) {
    // Présentation du formulaire papier : année scolaire centrée, titre encadré.
    if (doc.overline) children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs(doc.overline, { bold: true, italics: true, size: 24 }) }));
    const edge = { style: BorderStyle.SINGLE, size: 12, color: "0F172A", space: 4 };
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        indent: { left: 3200, right: 3200 },
        spacing: { after: 160 },
        border: { top: edge, bottom: edge, left: edge, right: edge },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: "FFF200" },
        children: runs(doc.title, { bold: true, size: 30, color: "0F172A" }),
      }),
    );
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs(doc.dateLine, { size: 18, color: "475569" }) }));
  } else {
    children.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 240 }, children: runs(doc.dateLine, { size: 22 }) }));
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 240 }, children: runs(doc.title, { bold: true, size: 30, color: "0F172A" }) }));
  }
  for (const block of doc.blocks) {
    const elements = blockElements(block);
    children.push(...elements);
    // Deux tableaux qui se suivent fusionneraient dans Word : un paragraphe les sépare.
    if (elements.at(-1) instanceof Table) children.push(new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: "", size: 8 })] }));
  }

  const file = new Document({
    creator: doc.school.name,
    title: doc.metaTitle ?? doc.title,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{ properties: { page: { margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } }, children }],
  });
  return Packer.toBuffer(file);
}
