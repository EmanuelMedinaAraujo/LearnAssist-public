import { makeHandwritten } from "./make-handwritten.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { DECKS, SCRIPT, SCRIPT_FILE, type FigureKind } from "./content.ts";
import { QUERIES } from "./queries.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const CORPUS_PDF_DIR = join(HERE, "pdf");
export const QUERIES_JSON = join(HERE, "queries.json");

const INK = rgb(0.1, 0.12, 0.23);
const GREY = rgb(0.5, 0.5, 0.55);
const BLUE = rgb(0.2, 0.45, 0.85);
const RED = rgb(0.85, 0.25, 0.2);

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

interface Plot {
  page: PDFPage;
  font: PDFFont;
  X: (x: number) => number;
  Y: (y: number) => number;
}

function axes(page: PDFPage, font: PDFFont, xr: [number, number], yr: [number, number], box = { x0: 150, x1: 700, y0: 70, y1: 470 }): Plot {
  const X = (x: number) => box.x0 + ((x - xr[0]) / (xr[1] - xr[0])) * (box.x1 - box.x0);
  const Y = (y: number) => box.y0 + ((y - yr[0]) / (yr[1] - yr[0])) * (box.y1 - box.y0);
  const ax = Math.max(xr[0], Math.min(xr[1], 0)), ay = Math.max(yr[0], Math.min(yr[1], 0));
  page.drawLine({ start: { x: box.x0, y: Y(ay) }, end: { x: box.x1, y: Y(ay) }, thickness: 1.5, color: INK });
  page.drawLine({ start: { x: X(ax), y: box.y0 }, end: { x: X(ax), y: box.y1 }, thickness: 1.5, color: INK });
  page.drawText("x", { x: box.x1 + 8, y: Y(ay) - 5, size: 14, font, color: INK });
  page.drawText("y", { x: X(ax) - 4, y: box.y1 + 8, size: 14, font, color: INK });
  for (let x = Math.ceil(xr[0]); x <= xr[1]; x++) {
    if (x === 0) continue;
    page.drawLine({ start: { x: X(x), y: Y(ay) - 5 }, end: { x: X(x), y: Y(ay) + 5 }, thickness: 1, color: INK });
    page.drawText(String(x), { x: X(x) - 4, y: Y(ay) - 20, size: 11, font, color: GREY });
  }
  for (let y = Math.ceil(yr[0]); y <= yr[1]; y++) {
    if (y === 0) continue;
    page.drawLine({ start: { x: X(ax) - 5, y: Y(y) }, end: { x: X(ax) + 5, y: Y(y) }, thickness: 1, color: INK });
    page.drawText(String(y), { x: X(ax) - 22, y: Y(y) - 4, size: 11, font, color: GREY });
  }
  return { page, font, X, Y };
}

function curve(p: Plot, f: (x: number) => number, from: number, to: number, yr: [number, number], color = BLUE, steps = 160) {
  let prev: { x: number; y: number } | null = null;
  for (let i = 0; i <= steps; i++) {
    const x = from + ((to - from) * i) / steps;
    const y = f(x);
    const ok = Number.isFinite(y) && y >= yr[0] && y <= yr[1];
    const pt = ok ? { x: p.X(x), y: p.Y(y) } : null;
    if (prev && pt) p.page.drawLine({ start: prev, end: pt, thickness: 2.5, color });
    prev = pt;
  }
}

const dot = (p: Plot, x: number, y: number, filled = true, color = RED) =>
  p.page.drawCircle({ x: p.X(x), y: p.Y(y), size: 6, ...(filled ? { color } : { borderColor: color, borderWidth: 2.5, color: rgb(1, 1, 1) }) });

function drawFigure(page: PDFPage, font: PDFFont, kind: FigureKind) {
  switch (kind) {
    case "numberline": {
      const y = 280, x0 = 140, step = 70;
      page.drawLine({ start: { x: x0 - 30, y }, end: { x: x0 + 8 * step + 30, y }, thickness: 2, color: INK });
      for (let k = 0; k <= 8; k++) {
        page.drawLine({ start: { x: x0 + k * step, y: y - 8 }, end: { x: x0 + k * step, y: y + 8 }, thickness: 1.5, color: INK });
        page.drawText(String(k - 2), { x: x0 + k * step - 5, y: y - 30, size: 14, font, color: INK });
      }
      const at = x0 + 4 * step;
      page.drawLine({ start: { x: at, y: y + 24 }, end: { x: x0 + 8 * step + 30, y: y + 24 }, thickness: 5, color: BLUE });
      page.drawLine({ start: { x: x0 + 8 * step + 30, y: y + 24 }, end: { x: x0 + 8 * step + 14, y: y + 34 }, thickness: 4, color: BLUE });
      page.drawLine({ start: { x: x0 + 8 * step + 30, y: y + 24 }, end: { x: x0 + 8 * step + 14, y: y + 14 }, thickness: 4, color: BLUE });
      page.drawCircle({ x: at, y: y + 24, size: 9, color: BLUE });
      return;
    }
    case "line_slope": {
      const yr: [number, number] = [-1, 6];
      const p = axes(page, font, [-2, 5], yr);
      curve(p, (x) => x + 1, -2, 5, yr);
      page.drawLine({ start: { x: p.X(1), y: p.Y(2) }, end: { x: p.X(2), y: p.Y(2) }, thickness: 2, color: RED });
      page.drawLine({ start: { x: p.X(2), y: p.Y(2) }, end: { x: p.X(2), y: p.Y(3) }, thickness: 2, color: RED });
      page.drawText("1", { x: (p.X(1) + p.X(2)) / 2 - 3, y: p.Y(2) - 18, size: 13, font, color: RED });
      page.drawText("1", { x: p.X(2) + 8, y: (p.Y(2) + p.Y(3)) / 2 - 4, size: 13, font, color: RED });
      return;
    }
    case "parabola_down": {
      const yr: [number, number] = [-5, 4];
      const p = axes(page, font, [-1, 5], yr);
      curve(p, (x) => -((x - 2) ** 2) + 3, -1, 5, yr);
      dot(p, 2, 3);
      page.drawText("(2, 3)", { x: p.X(2) + 12, y: p.Y(3) + 4, size: 13, font, color: RED });
      return;
    }
    case "v_shape": {
      const yr: [number, number] = [-1, 5];
      const p = axes(page, font, [-3, 5], yr);
      curve(p, (x) => Math.abs(x - 1), -3, 5, yr);
      dot(p, 1, 0);
      return;
    }
    case "exp_growth": {
      const yr: [number, number] = [-1, 8];
      const p = axes(page, font, [-3, 3], yr);
      curve(p, (x) => 2 ** x, -3, 3, yr);
      dot(p, 0, 1);
      page.drawText("(0, 1)", { x: p.X(0) + 12, y: p.Y(1) + 6, size: 13, font, color: RED });
      return;
    }
    case "log_curve": {
      const yr: [number, number] = [-3, 3];
      const p = axes(page, font, [-1, 8], yr);
      curve(p, (x) => Math.log2(x), 0.13, 8, yr, BLUE, 300);
      dot(p, 1, 0);
      page.drawText("(1, 0)", { x: p.X(1) + 10, y: p.Y(0) + 10, size: 13, font, color: RED });
      return;
    }
    case "tangent": {
      const yr: [number, number] = [-1, 4];
      const p = axes(page, font, [-2, 3], yr);
      curve(p, (x) => (x * x) / 2, -2, 3, yr);
      curve(p, (x) => x - 0.5, -0.5, 3, yr, RED);
      dot(p, 1, 0.5);
      return;
    }
    case "sign_chart": {
      const y = 260, x0 = 150, x1 = 700, xm1 = 330, xp1 = 520;
      page.drawText("f'(x)", { x: 70, y: y + 50, size: 16, font, color: INK });
      page.drawText("f(x)", { x: 70, y: y - 60, size: 16, font, color: INK });
      page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: 2, color: INK });
      for (const [x, label] of [[xm1, "-1"], [xp1, "1"]] as const) {
        page.drawLine({ start: { x, y: y - 90 }, end: { x, y: y + 90 }, thickness: 1, color: GREY, dashArray: [4, 4] });
        page.drawText(label, { x: x - 6, y: y - 22, size: 14, font, color: INK });
        page.drawText("0", { x: x - 4, y: y + 44, size: 16, font, color: INK });
      }
      const mids = [(x0 + xm1) / 2, (xm1 + xp1) / 2, (xp1 + x1) / 2];
      ["+", "-", "+"].forEach((s, i) => page.drawText(s, { x: mids[i] - 6, y: y + 44, size: 26, font, color: s === "+" ? BLUE : RED }));
      mids.forEach((m, i) => {
        const up = i !== 1;
        const a = { x: m - 30, y: up ? y - 80 : y - 40 }, b = { x: m + 30, y: up ? y - 40 : y - 80 };
        page.drawLine({ start: a, end: b, thickness: 3, color: up ? BLUE : RED });
        page.drawLine({ start: b, end: { x: b.x - 12, y: b.y + (up ? -2 : 8) }, thickness: 3, color: up ? BLUE : RED });
        page.drawLine({ start: b, end: { x: b.x - 4, y: b.y + (up ? -12 : 12) }, thickness: 3, color: up ? BLUE : RED });
      });
      return;
    }
  }
}

export async function makeCorpus(outDir = CORPUS_PDF_DIR, queriesJson = QUERIES_JSON) {
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];

  for (const deck of DECKS) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(deck.slides[0].title);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    deck.slides.forEach((s, i) => {
      const page = pdf.addPage([842, 595]);
      page.drawText(s.title, { x: 50, y: 525, size: s.figure ? 22 : 26, font: bold, color: INK });
      let y = 455;
      for (const line of s.lines)
        for (const [k, part] of wrap(line, font, 18, 720).entries()) {
          if (k === 0) page.drawCircle({ x: 58, y: y + 6, size: 3, color: INK });
          page.drawText(part, { x: 72, y, size: 18, font, color: INK });
          y -= 30;
        }
      if (s.figure) drawFigure(page, font, s.figure.kind);
      page.drawText(deck.footer, { x: 50, y: 22, size: 9, font, color: GREY });
      page.drawText(String(i + 1), { x: 790, y: 22, size: 10, font, color: GREY });
    });
    writeFileSync(join(outDir, deck.file), await pdf.save());
    written.push(deck.file);
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle("Mathematics 1 - Lecture notes");
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  SCRIPT.forEach((p, i) => {
    const page = pdf.addPage([595, 842]);
    page.drawText(`Mathematics 1 - Lecture notes, page ${i + 1}`, { x: 60, y: 805, size: 9, font, color: GREY });
    let y = 770;
    for (const sec of p.sections) {
      page.drawText(sec.heading, { x: 60, y, size: 12.5, font: bold, color: INK });
      y -= 20;
      for (const para of sec.paragraphs) {
        for (const line of wrap(para, font, 10.5, 475)) {
          page.drawText(line, { x: 60, y, size: 10.5, font, color: INK });
          y -= 13.5;
        }
        y -= 7;
      }
      y -= 8;
      if (y < 60) throw new Error(`script page ${p.key} overflows`);
    }
    page.drawText(String(i + 1), { x: 290, y: 30, size: 10, font, color: GREY });
  });
  writeFileSync(join(outDir, SCRIPT_FILE), await pdf.save());
  written.push(SCRIPT_FILE);

  written.push(...(await makeHandwritten(outDir)));

  writeFileSync(queriesJson, JSON.stringify(QUERIES, null, 2) + "\n");
  return { outDir, files: written, queriesJson };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await makeCorpus(process.argv[2] ?? CORPUS_PDF_DIR);
  console.log(`wrote ${r.files.length} PDFs to ${r.outDir} and ${QUERIES.length} queries to ${r.queriesJson}`);
}
