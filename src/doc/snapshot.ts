import type { LongTaskCrop, LongTaskFocus } from "../../shared/schema.ts";
import type { PageCanvases } from "../components/PageView.tsx";
import { unionBox } from "./ink.ts";
import type { PageMeta, Stroke } from "./types.ts";

function composite(c: PageCanvases): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = c.ink.width;
  out.height = c.ink.height;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c.pdf, 0, 0, out.width, out.height);
  ctx.drawImage(c.ink, 0, 0);
  return out;
}

function toJpeg(canvas: HTMLCanvasElement, maxW: number, quality = 0.82): string {
  let src = canvas;
  if (canvas.width > maxW) {
    src = document.createElement("canvas");
    src.width = maxW;
    src.height = Math.round((canvas.height * maxW) / canvas.width);
    src.getContext("2d")!.drawImage(canvas, 0, 0, src.width, src.height);
  }
  return src.toDataURL("image/jpeg", quality).split(",")[1];
}

const LONG_TASK_IMAGE_MAX_EDGE = 1568;

export function longTaskImageWidth(width: number, height: number): number | null {
  const w = Math.min(width, LONG_TASK_IMAGE_MAX_EDGE, Math.ceil((width * (LONG_TASK_IMAGE_MAX_EDGE + 0.5)) / height) - 1);
  const h = Math.round((height * w) / width);
  return Math.min(w, h) >= 256 && w * h >= 78_400 ? w : null;
}

export interface Snapshot {
  page_image: string;
  long_task_image?: string;
  long_task_focus?: LongTaskFocus;
  long_task_crop?: LongTaskCrop;
  longTaskStrokeId?: string;
  focus_image: string | null;
  focus_kind: "pointer" | "recent_ink" | "none";
  image_size: { width: number; height: number };
}

function cropFocus(full: HTMLCanvasElement, meta: PageMeta, scale: number, box: ReturnType<typeof unionBox>): string {
  const pad = 40;
  const minW = 260, minH = 140;
  let x0 = box.minX - pad, y0 = box.minY - pad, x1 = box.maxX + pad, y1 = box.maxY + pad;
  if (x1 - x0 < minW) { const cx = (x0 + x1) / 2; x0 = cx - minW / 2; x1 = cx + minW / 2; }
  if (y1 - y0 < minH) { const cy = (y0 + y1) / 2; y0 = cy - minH / 2; y1 = cy + minH / 2; }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0);
  x1 = Math.min(meta.width, x1); y1 = Math.min(meta.height, y1);
  const crop = document.createElement("canvas");
  crop.width = Math.round((x1 - x0) * scale);
  crop.height = Math.round((y1 - y0) * scale);
  crop.getContext("2d")!.drawImage(full, x0 * scale, y0 * scale, crop.width, crop.height, 0, 0, crop.width, crop.height);
  return toJpeg(crop, 1000, 0.88);
}

export function snapshotPage(c: PageCanvases, meta: PageMeta, strokes: Stroke[], sinceTs: number, longTask?: { since: number; focusStrokeId?: string }): Snapshot {
  const full = composite(c);
  const now = Date.now();
  const studentStrokes = strokes.filter((s) => s.page === meta.id && (s.tool === "pen" || s.tool === "pointer"));
  const pointer = studentStrokes.filter((s) => s.tool === "pointer" && s.t > sinceTs);
  const focus = pointer.length ? pointer : studentStrokes.filter((s) => s.tool === "pen" && s.t > Math.max(sinceTs, now - 30_000));
  const iw = Math.min(full.width, 1400);
  const focus_image = focus.length ? cropFocus(full, meta, c.scale, unionBox(focus)) : null;
  const snapshot: Snapshot = {
    page_image: toJpeg(full, 1400),
    focus_image,
    focus_kind: pointer.length ? "pointer" : focus.length ? "recent_ink" : "none",
    image_size: { width: iw, height: Math.round((full.height * iw) / full.width) },
  };

  if (!longTask) return snapshot;
  const longWidth = longTaskImageWidth(full.width, full.height);
  if (longWidth === null) return snapshot;

  let latest: Stroke | undefined;
  for (const stroke of studentStrokes) {
    const since = stroke.tool === "pointer" ? longTask.since : Math.max(longTask.since, now - 30_000);
    if (stroke.t > since && (!latest || stroke.t >= latest.t)) latest = stroke;
  }
  latest ??= studentStrokes.find((stroke) => stroke.id === longTask.focusStrokeId);
  if (!latest) return { ...snapshot, long_task_image: toJpeg(full, longWidth) };

  const box = unionBox([latest]);
  if (focus.length !== 1 || focus[0] !== latest) {
    snapshot.long_task_crop = {
      kind: latest.tool === "pointer" ? "pointer" : "recent_ink",
      image: cropFocus(full, meta, c.scale, box),
    };
  }
  const ctx = full.getContext("2d")!;
  const line = 4 * (full.width / longWidth);
  const pad = 8 + line;
  const x0 = Math.max(line, box.minX * c.scale - pad);
  const y0 = Math.max(line, box.minY * c.scale - pad);
  const x1 = Math.min(full.width - line, box.maxX * c.scale + pad);
  const y1 = Math.min(full.height - line, box.maxY * c.scale + pad);
  ctx.lineWidth = line;
  ctx.strokeStyle = "#0087a4";
  ctx.setLineDash([line * 2, line]);
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  snapshot.long_task_focus = { x: Math.round((50 * (x0 + x1)) / full.width), y: Math.round((50 * (y0 + y1)) / full.height) };
  snapshot.longTaskStrokeId = latest.id;
  snapshot.long_task_image = toJpeg(full, longWidth);
  return snapshot;
}
