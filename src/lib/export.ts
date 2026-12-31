// Table export to PDF (pdf-lib), Excel (exceljs) and CSV. Used by reports, staff list, etc.
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";

export interface Column {
  key: string;
  label: string;
  type?: "text" | "money" | "number" | "date";
  width?: number; // relative weight
}
export interface TableData {
  title: string;
  subtitle?: string;
  company: { name: string; address?: string | null; logo?: string | null };
  columns: Column[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
}

const NAVY = rgb(0.06, 0.13, 0.3);
const GOLD = rgb(0.79, 0.63, 0.2);

/** Standard PDF fonts only support WinAnsi characters */
export const pdfSafe = (s: unknown) =>
  String(s ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export function fmtCell(v: unknown, type?: Column["type"]) {
  if (v === null || v === undefined || v === "") return "";
  if (type === "money") return Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (type === "number") return String(Number(v));
  if (v instanceof Date) return v.toISOString().slice(0, 10).split("-").reverse().join("-");
  return String(v);
}

function fit(text: string, font: PDFFont, size: number, width: number) {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t + "..", size) > width) t = t.slice(0, -1);
  return t + "..";
}

export async function embedLogo(doc: PDFDocument, logo?: string | null) {
  if (!logo) return null;
  const m = logo.match(/^data:image\/(png|jpe?g);base64,(.+)$/);
  if (!m) return null;
  try {
    const bytes = Buffer.from(m[2], "base64");
    return m[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
}

export async function tableToPdf(t: TableData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedLogo(doc, t.company.logo);
  const landscape = t.columns.length > 6;
  const [W, H] = landscape ? [842, 595] : [595, 842];
  const M = 30;
  const size = t.columns.length > 10 ? 7 : 8;
  const rowH = size + 7;
  const totalW = W - 2 * M;
  const weights = t.columns.map((c) => c.width ?? (c.type === "money" ? 1.1 : c.type === "date" ? 1 : 1.4));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / sumW) * totalW);
  let page: PDFPage;
  let y = 0;
  const pages: PDFPage[] = [];

  const header = () => {
    page = doc.addPage([W, H]);
    pages.push(page);
    y = H - M;
    let x = M;
    if (logo) {
      const s = 34 / logo.height;
      page.drawImage(logo, { x, y: y - 34, width: logo.width * s, height: 34 });
      x += logo.width * s + 8;
    }
    page.drawText(pdfSafe(t.company.name), { x, y: y - 14, size: 14, font: bold, color: NAVY });
    if (t.company.address) page.drawText(fit(pdfSafe(t.company.address), font, 8, totalW - x), { x, y: y - 26, size: 8, font });
    y -= 42;
    page.drawRectangle({ x: M, y: y, width: totalW, height: 1.5, color: GOLD });
    y -= 16;
    page.drawText(pdfSafe(t.title), { x: M, y, size: 12, font: bold, color: NAVY });
    if (t.subtitle) page.drawText(fit(pdfSafe(t.subtitle), font, 8, totalW / 2), { x: W - M - Math.min(font.widthOfTextAtSize(pdfSafe(t.subtitle), 8), totalW / 2), y, size: 8, font });
    y -= 10;
    // header row
    page.drawRectangle({ x: M, y: y - rowH + 2, width: totalW, height: rowH, color: NAVY });
    let cx = M;
    t.columns.forEach((c, i) => {
      const txt = fit(pdfSafe(c.label), bold, size, widths[i] - 4);
      const tw = bold.widthOfTextAtSize(txt, size);
      const tx = c.type === "money" || c.type === "number" ? cx + widths[i] - 2 - tw : cx + 2;
      page.drawText(txt, { x: tx, y: y - rowH + 6, size, font: bold, color: rgb(1, 1, 1) });
      cx += widths[i];
    });
    y -= rowH;
  };

  const drawRow = (r: Record<string, unknown>, isTotal = false, idx = 0) => {
    if (y < M + rowH + 14) header();
    if (isTotal) page.drawRectangle({ x: M, y: y - rowH + 2, width: totalW, height: rowH, color: rgb(0.98, 0.94, 0.82) });
    else if (idx % 2 === 1) page.drawRectangle({ x: M, y: y - rowH + 2, width: totalW, height: rowH, color: rgb(0.95, 0.96, 0.98) });
    let cx = M;
    t.columns.forEach((c, i) => {
      const f = isTotal ? bold : font;
      const txt = fit(pdfSafe(fmtCell(r[c.key], c.type)), f, size, widths[i] - 4);
      const tw = f.widthOfTextAtSize(txt, size);
      const tx = c.type === "money" || c.type === "number" ? cx + widths[i] - 2 - tw : cx + 2;
      page.drawText(txt, { x: tx, y: y - rowH + 6, size, font: f });
      cx += widths[i];
    });
    y -= rowH;
  };

  header();
  if (t.rows.length === 0) {
    page!.drawText("No records found for the selected filters.", { x: M, y: y - 14, size: 9, font });
  }
  t.rows.forEach((r, i) => drawRow(r, false, i));
  if (t.totals) drawRow(t.totals, true);
  const gen = `Generated ${new Date().toLocaleString("en-IN")} - RKS HR MASTER`;
  pages.forEach((p, i) => {
    p.drawText(pdfSafe(gen), { x: M, y: 14, size: 7, font, color: rgb(0.4, 0.4, 0.4) });
    const pn = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pn, { x: W - M - font.widthOfTextAtSize(pn, 7), y: 14, size: 7, font, color: rgb(0.4, 0.4, 0.4) });
  });
  return doc.save();
}

export async function tableToXlsx(t: TableData): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "RKS HR MASTER";
  const ws = wb.addWorksheet(t.title.slice(0, 30).replace(/[\\/?*[\]:]/g, " "));
  ws.addRow([t.company.name]).font = { bold: true, size: 14, color: { argb: "FF0F214D" } };
  ws.addRow([t.title + (t.subtitle ? "  |  " + t.subtitle : "")]).font = { bold: true };
  ws.addRow([]);
  const hr = ws.addRow(t.columns.map((c) => c.label));
  hr.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F214D" } };
  });
  const val = (v: unknown, type?: Column["type"]) => {
    if (v === null || v === undefined || v === "") return null;
    if (type === "money" || type === "number") return Number(v);
    if (v instanceof Date) return v;
    return String(v);
  };
  for (const r of t.rows) ws.addRow(t.columns.map((c) => val(r[c.key], c.type)));
  if (t.totals) {
    const tr = ws.addRow(t.columns.map((c) => val(t.totals![c.key], c.type)));
    tr.font = { bold: true };
  }
  t.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.type === "money" ? 14 : c.type === "date" ? 12 : 20;
    if (c.type === "money") col.numFmt = "#,##0.00";
    if (c.type === "date") col.numFmt = "dd-mm-yyyy";
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function tableToCsv(t: TableData): string {
  const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [t.columns.map((c) => esc(c.label)).join(",")];
  const cell = (v: unknown, type?: Column["type"]) =>
    v === null || v === undefined ? "" : type === "money" ? Number(v).toFixed(2) : fmtCell(v, type);
  for (const r of t.rows) lines.push(t.columns.map((c) => esc(cell(r[c.key], c.type))).join(","));
  if (t.totals) lines.push(t.columns.map((c) => esc(cell(t.totals![c.key], c.type))).join(","));
  return "\uFEFF" + lines.join("\r\n");
}

export async function exportTable(t: TableData, format: string) {
  const base = t.title.replace(/[^\w]+/g, "_");
  if (format === "pdf") return { data: await tableToPdf(t), filename: base + ".pdf", mime: "application/pdf" };
  if (format === "xlsx") return { data: await tableToXlsx(t), filename: base + ".xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  return { data: tableToCsv(t), filename: base + ".csv", mime: "text/csv; charset=utf-8" };
}
