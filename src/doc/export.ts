import { PDFDocument, rgb } from "pdf-lib";
import { drawTutorText, strokeToSvgPath } from "./ink.ts";
import { tutorBox } from "./lines.ts";
import type { DocState, Stroke } from "./types.ts";

const TEXT_SCALE = 4;

function textImage(s: Stroke) {
  const box = tutorBox(s);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((box.x1 - box.x0) * TEXT_SCALE);
  canvas.height = Math.ceil(s.size * 1.4 * TEXT_SCALE);
  const top = box.y0 - s.size * 0.2;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(-box.x0 * TEXT_SCALE, -top * TEXT_SCALE);
  drawTutorText(ctx, s, TEXT_SCALE);
  return { png: canvas.toDataURL("image/png"), x: box.x0, y: top, width: canvas.width / TEXT_SCALE, height: canvas.height / TEXT_SCALE };
}

export interface ExportOptions {
  includePointerMarks: boolean;
}

export async function exportAnnotatedPdf(doc: DocState, opts: ExportOptions): Promise<Uint8Array> {
  const pdf = doc.pdfBytes ? await PDFDocument.load(doc.pdfBytes, { ignoreEncryption: true }) : await PDFDocument.create();
  const originals = doc.pdfBytes ? pdf.getPages() : [];
  const kept = new Set(doc.pages.map((p) => p.source));
  for (let i = originals.length - 1; i >= 0; i--) if (!kept.has(i)) pdf.removePage(i);

  for (const [at, meta] of doc.pages.entries()) {
    const original = meta.source === null ? undefined : originals[meta.source];
    const page = original ?? pdf.insertPage(at, [meta.width, meta.height]);
    const sx = page.getWidth() / meta.width;
    const sy = page.getHeight() / meta.height;
    for (const s of doc.strokes) {
      if (s.page !== meta.id) continue;
      if (s.tool === "pointer" && !opts.includePointerMarks) continue;
      if (s.tool === "tutor") {
        const t = textImage(s);
        page.drawImage(await pdf.embedPng(t.png), { x: t.x * sx, y: page.getHeight() - (t.y + t.height) * sy, width: t.width * sx, height: t.height * sy });
        continue;
      }
      const path = strokeToSvgPath(s);
      if (!path) continue;
      page.drawSvgPath(path, {
        x: 0,
        y: page.getHeight(),
        scale: Math.min(sx, sy),
        color: hex(s.color),
        opacity: s.tool === "pointer" ? 0.4 : 1,
        borderWidth: 0,
      });
    }
  }

  pdf.setTitle(`${doc.name} (annotated)`);
  pdf.setProducer("LearnAssist");
  return pdf.save();
}

function hex(h: string) {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
