import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { textLines } from "./lines.ts";
import type { PageMeta } from "./types.ts";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface LoadedPdf {
  proxy: PDFDocumentProxy;
  pages: PageMeta[];
}

export async function loadPdf(bytes: Uint8Array): Promise<LoadedPdf> {
  const proxy = await pdfjs.getDocument({ data: bytes.slice(), wasmUrl: "/pdfjs/wasm/" }).promise;
  const pages: PageMeta[] = [];
  for (let i = 1; i <= proxy.numPages; i++) {
    const page = await proxy.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    pages.push({ id: i - 1, source: i - 1, width: vp.width, height: vp.height, text: await readText(page, vp).catch(() => []) });
  }
  return { proxy, pages };
}

async function readText(page: PDFPageProxy, vp: pdfjs.PageViewport) {
  const { items } = await page.getTextContent();
  return textLines(
    items.flatMap((item) => {
      if (!("str" in item) || !item.str.trim()) return [];
      const [a, b, c, d, x, y] = item.transform;
      const height = item.height || 10;
      const along = item.width / (Math.hypot(a, b) || 1);
      const up = height / (Math.hypot(c, d) || 1);
      const corners = [-0.22, 0.85].flatMap((v) => [0, 1].map((u) => vp.convertToViewportPoint(x + a * along * u + c * up * v, y + b * along * u + d * up * v)));
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      return [{ text: item.str, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }];
    }),
  );
}

export function renderPage(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number) {
  const viewport = page.getViewport({ scale });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  return page.render({ canvas, viewport });
}

export function renderBlank(canvas: HTMLCanvasElement, meta: PageMeta, scale: number) {
  canvas.width = Math.round(meta.width * scale);
  canvas.height = Math.round(meta.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#dde3ee";
  ctx.lineWidth = Math.max(1, scale * 0.5);
  const step = 14.17 * scale;
  for (let x = step; x < canvas.width; x += step) line(ctx, x, 0, x, canvas.height);
  for (let y = step; y < canvas.height; y += step) line(ctx, 0, y, canvas.width, y);
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
