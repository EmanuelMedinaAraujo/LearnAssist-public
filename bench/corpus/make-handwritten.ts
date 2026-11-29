import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import { NOTES, type NotePage, type SketchKind } from "./handwritten.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const W = 1240;
const H = 1754;
const RULE = 62;
const LEFT = 165;

GlobalFonts.registerFromPath(join(HERE, "fonts", "Caveat.ttf"), "Caveat");

function rng(seed: string) {
  let h = 1779033703;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stroke(ctx: SKRSContext2D, pts: [number, number][], r: () => number, width = 3.4) {
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + (r() - 0.5) * 2.2, y + (r() - 0.5) * 2.2) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function line(ctx: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, r: () => number, width?: number) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 14));
  stroke(ctx, Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n] as [number, number]), r, width);
}

function axes(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: () => number) {
  line(ctx, x, y + h, x + w, y + h, r);
  line(ctx, x + w, y + h, x + w - 16, y + h - 9, r);
  line(ctx, x + w, y + h, x + w - 16, y + h + 9, r);
  line(ctx, x, y + h, x, y, r);
  line(ctx, x, y, x - 9, y + 16, r);
  line(ctx, x, y, x + 9, y + 16, r);
}

function sketch(ctx: SKRSContext2D, kind: SketchKind, top: number, r: () => number) {
  const x = LEFT + 60;
  const w = 620;
  const h = 300;
  axes(ctx, x, top, w, h, r);
  if (kind === "convergent_sequence") {
    const limit = top + 110;
    for (let i = 0; i < 26; i++) line(ctx, x + 10 + i * 24, limit, x + 22 + i * 24, limit, r, 2.2);
    for (let n = 1; n <= 14; n++) {
      const px = x + n * 40;
      const py = limit + (n % 2 ? 1 : -1) * (170 / n) * (n % 2 ? 1 : 0.6);
      ctx.beginPath();
      ctx.arc(px + (r() - 0.5) * 3, py + (r() - 0.5) * 3, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = "40px Caveat";
    ctx.fillText("limit", x + w - 70, limit - 14);
    ctx.fillText("n", x + w - 10, top + h + 40);
  } else {
    const f = (t: number) => top + h - 30 - 210 * (0.25 + 0.75 * Math.sin((t * Math.PI) / 1.15) ** 2);
    const pts = Array.from({ length: 41 }, (_, i) => [x + 20 + (i * (w - 60)) / 40, f(i / 40)] as [number, number]);
    stroke(ctx, pts, r);
    const a = x + 150;
    const b = x + 450;
    line(ctx, a, top + h, a, f((a - x - 20) / (w - 60)), r, 2.6);
    line(ctx, b, top + h, b, f((b - x - 20) / (w - 60)), r, 2.6);
    for (let hx = a + 18; hx < b; hx += 22) line(ctx, hx, top + h - 4, hx, f((hx - x - 20) / (w - 60)) + 8, r, 1.8);
    ctx.font = "40px Caveat";
    ctx.fillText("a", a - 8, top + h + 42);
    ctx.fillText("b", b - 8, top + h + 42);
    ctx.fillText("f(x)", x + w - 120, f(0.95) - 18);
  }
  return top + h + 70;
}

function write(ctx: SKRSContext2D, text: string, y: number, size: number, r: () => number): number {
  ctx.font = `${size}px Caveat`;
  let x = LEFT + 8 + r() * 18;
  for (const word of text.split(" ")) {
    const wWidth = ctx.measureText(word).width;
    if (x + wWidth > W - 70) {
      y += RULE;
      x = LEFT + 30 + r() * 12;
    }
    ctx.save();
    ctx.translate(x, y + (r() - 0.5) * 6);
    ctx.rotate((r() - 0.5) * 0.05);
    ctx.globalAlpha = 0.82 + r() * 0.18;
    ctx.fillText(word, 0, 0);
    ctx.restore();
    x += wWidth + size * (0.26 + r() * 0.12);
  }
  return y;
}

export function renderNotePage(page: NotePage, seed: string): Buffer {
  const r = rng(seed);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fbfaf5";
  ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate((r() - 0.5) * 0.018);
  ctx.translate(-W / 2, -H / 2);
  ctx.strokeStyle = "#c8d6ea";
  ctx.lineWidth = 2;
  for (let y = 150; y < H - 40; y += RULE) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.strokeStyle = "#e7a3a3";
  ctx.beginPath();
  ctx.moveTo(LEFT - 20, 0);
  ctx.lineTo(LEFT - 20, H);
  ctx.stroke();

  ctx.fillStyle = "#1c2a63";
  ctx.strokeStyle = "#1c2a63";
  let y = 150 + RULE - 14;
  const end = write(ctx, page.heading, y, 66, r);
  const hw = Math.min(W - LEFT - 120, ctx.measureText(page.heading).width + 30);
  line(ctx, LEFT + 6, end + 14, LEFT + 6 + hw, end + 10, r, 3);
  y = end + RULE * 2;
  for (const l of page.lines) y = write(ctx, l, y, 48, r) + RULE;
  if (page.sketch) sketch(ctx, page.sketch.kind, y - 20, r);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(60,60,60,${0.04 + r() * 0.08})`;
    ctx.fillRect(r() * W, r() * H, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  return canvas.toBuffer("image/jpeg", 72);
}

export async function makeHandwritten(outDir: string): Promise<string[]> {
  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  for (const set of NOTES) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(set.file.replace(/\.pdf$/, ""));
    for (const p of set.pages) {
      const jpg = await pdf.embedJpg(renderNotePage(p, `${set.id}:${p.key}`));
      pdf.addPage([595.28, 841.89]).drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }
    writeFileSync(join(outDir, set.file), await pdf.save());
    files.push(set.file);
  }
  return files;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] ?? join(HERE, "pdf");
  console.log("wrote", await makeHandwritten(out));
  if (process.argv[3]) for (const set of NOTES) set.pages.forEach((p, i) => writeFileSync(join(process.argv[3], `${set.id}-p${i + 1}.jpg`), renderNotePage(p, `${set.id}:${p.key}`)));
}
