import type { PageLine } from "../../shared/schema.ts";
import { bbox } from "./ink.ts";
import type { Box, PageMeta, Stroke } from "./types.ts";

const MIN_STROKE_HEIGHT = 10;
const WORD_GAP = 36;
const LINE_OVERLAP = 0.4;
const MAX_PER_KIND = 60;
const MAX_TEXT = 80;
const MARK_PADDING = 6;
const MIN_MARK_PADDING = 1.5;

export interface LineBox extends Box {
  id: string;
  kind: PageLine["kind"];
  text?: string;
}

export type MarkBox = Box & { leftPad?: number; rightPad?: number };

interface PenBox extends Box {
  fractionBar: boolean;
}

const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const middleY = (b: Box) => (b.y0 + b.y1) / 2;

function sameLine(a: Box, b: Box): boolean {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const gap = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
  return gap <= WORD_GAP && overlap >= LINE_OVERLAP * Math.min(a.y1 - a.y0, b.y1 - b.y0);
}

export function mergeLines<T extends Box>(boxes: T[], join: (a: T, b: T) => T): T[] {
  const out: T[] = [];
  for (const next of [...boxes].sort((a, b) => a.x0 - b.x0)) {
    let merged = next;
    for (let i = out.length - 1; i >= 0; i--) {
      if (!sameLine(out[i], merged)) continue;
      merged = join(out[i], merged);
      out.splice(i, 1);
      i = out.length;
    }
    out.push(merged);
  }
  return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

function penBoxes(strokes: Stroke[]): PenBox[] {
  return strokes
    .filter((s) => s.tool === "pen" && s.points.length)
    .map((s) => {
      const b = bbox(s.points);
      const pad = s.size / 2;
      const width = b.maxX - b.minX;
      const height = b.maxY - b.minY;
      return { x0: b.minX - pad, y0: b.minY - pad, x1: b.maxX + pad, y1: b.maxY + pad, fractionBar: width >= 10 && width >= 4 * height };
    });
}

export function writtenLines(strokes: Stroke[]): Box[] {
  const boxes = penBoxes(strokes);
  const used = new Set<PenBox>();
  const fractions: Box[] = [];
  for (const bar of boxes) {
    if (!bar.fractionBar) continue;
    const y = middleY(bar);
    const reach = Math.max(15, Math.min(42, (bar.x1 - bar.x0) * 1.3));
    const aligned = boxes.filter((b) => {
      const x = (b.x0 + b.x1) / 2;
      const dy = Math.abs(middleY(b) - y);
      return !b.fractionBar && !used.has(b) && x >= bar.x0 && x <= bar.x1 && dy >= 4 && dy <= reach;
    });
    const above = aligned.filter((b) => middleY(b) < y && b.y1 <= y + 2);
    const below = aligned.filter((b) => middleY(b) > y && b.y0 >= y - 2);
    if (!above.length || !below.length) continue;
    const parts = [bar, ...above, ...below];
    parts.forEach((b) => used.add(b));
    fractions.push(parts.reduce<Box>(union, bar));
  }
  const rows = boxes.filter((b) => !used.has(b)).map((b) => {
    const grow = Math.max(0, MIN_STROKE_HEIGHT - (b.y1 - b.y0)) / 2;
    return { x0: b.x0, y0: b.y0 - grow, x1: b.x1, y1: b.y1 + grow };
  });
  return mergeLines([...rows, ...fractions], union);
}

export const textLines = (items: (Box & { text: string })[]) =>
  mergeLines(items, (a, b) => {
    const [first, second] = a.x0 <= b.x0 ? [a, b] : [b, a];
    return { ...union(a, b), text: `${first.text} ${second.text}`.replace(/\s+/g, " ").trim() };
  });

const tutorLines = (strokes: Stroke[]) => strokes.filter((s) => s.tool === "tutor");

export function occupied(meta: PageMeta, strokes: Stroke[]): Box[] {
  const onPage = strokes.filter((s) => s.page === meta.id);
  return [...(meta.text ?? []), ...writtenLines(onPage), ...tutorLines(onPage).map(tutorBox)];
}

export const stillThere = (line: LineBox, now: LineBox[]) =>
  now.some((l) => l.kind === line.kind && overlaps(l, line));

export function markTarget(line: LineBox, target: PageLine["box"] | undefined, meta: PageMeta, strokes: Stroke[]): MarkBox | null {
  if (!target || line.kind !== "written") return line;
  const [left, top, right, bottom] = target;
  const area = { x0: left * meta.width / 1000, y0: top * meta.height / 1000, x1: right * meta.width / 1000, y1: bottom * meta.height / 1000 };
  const candidates = penBoxes(strokes.filter((s) => s.page === meta.id)).filter((b) => overlaps(b, line));
  const hits = candidates.filter((b) => overlaps(b, area));
  if (!hits.length) return null;
  const box = hits.slice(1).reduce<Box>(union, { x0: hits[0].x0, y0: hits[0].y0, x1: hits[0].x1, y1: hits[0].y1 });
  let leftPad = MARK_PADDING;
  let rightPad = MARK_PADDING;
  for (const b of candidates) {
    if (hits.includes(b) || b.y0 >= box.y1 + MARK_PADDING || b.y1 <= box.y0 - MARK_PADDING) continue;
    if (b.x1 <= box.x0) leftPad = Math.min(leftPad, (box.x0 - b.x1) / 2);
    else if (b.x0 >= box.x1) rightPad = Math.min(rightPad, (b.x0 - box.x1) / 2);
    else if (overlaps(b, box)) return null;
  }
  if (leftPad < MIN_MARK_PADDING || rightPad < MIN_MARK_PADDING) return null;
  return { ...box, ...(leftPad < MARK_PADDING ? { leftPad } : {}), ...(rightPad < MARK_PADDING ? { rightPad } : {}) };
}

export function pageLines(meta: PageMeta, strokes: Stroke[]): LineBox[] {
  const onPage = strokes.filter((s) => s.page === meta.id);
  const printed = (meta.text ?? []).slice(0, MAX_PER_KIND).map((l, i) => ({ ...l, id: `P${i + 1}`, kind: "printed" as const, text: l.text.slice(0, MAX_TEXT) }));
  const written = writtenLines(onPage)
    .slice(-MAX_PER_KIND)
    .map((b, i) => ({ ...b, id: `W${i + 1}`, kind: "written" as const }));
  const tutor = tutorLines(onPage)
    .slice(-20)
    .map((s, i) => ({ ...tutorBox(s), id: `T${i + 1}`, kind: "tutor" as const, text: s.text }));
  return [...printed, ...written, ...tutor];
}

export function promptLines(meta: PageMeta, lines: LineBox[]): PageLine[] {
  const n = (v: number, size: number) => Math.round(Math.max(0, Math.min(1, v / size)) * 1000);
  return lines.map((l) => ({
    id: l.id,
    kind: l.kind,
    box: [n(l.x0, meta.width), n(l.y0, meta.height), n(l.x1, meta.width), n(l.y1, meta.height)],
    ...(l.text ? { text: l.text } : {}),
  }));
}

export function tutorBox(s: Pick<Stroke, "points" | "size">): Box {
  const [x0, y] = s.points[0];
  return { x0, y0: y - s.size / 2, x1: s.points[s.points.length - 1][0], y1: y + s.size / 2 };
}

const STEP_GAP = 7;
const MARGIN = 10;
export const stepSize = (anchor: Box) => Math.max(21, Math.min(30, anchor.y1 - anchor.y0));

export function placeStep(anchor: Box, taken: Box[], page: Pick<PageMeta, "width" | "height" | "text">, width: number, height: number): Box | null {
  const at = (x: number, y: number): Box => ({ x0: x, y0: y, x1: x + width, y1: y + height });
  const headings = (page.text ?? []).filter((l) => /^(?:\(\d+\)|\d+[.)])\s+\S/.test(l.text.trimStart()));
  const next = headings.find((l) => l.y0 > middleY(anchor));
  const current = headings.findLast((l) => l.y0 <= middleY(anchor));
  const top = Math.max(MARGIN, (current?.y1 ?? 0) + STEP_GAP);
  const bottom = Math.min(page.height - MARGIN, (next?.y0 ?? page.height) - STEP_GAP);
  if (width > page.width - MARGIN * 2 || height > bottom - top) return null;
  const fitX = (x: number) => Math.max(MARGIN, Math.min(x, page.width - MARGIN - width));
  const down = (x: number, y: number): Box | null => {
    let box = at(x, Math.max(y, top));
    for (let hit = taken.find((b) => overlaps(b, box)); hit; hit = taken.find((b) => overlaps(b, box))) {
      box = at(x, hit.y1 + STEP_GAP);
    }
    return box.y1 <= bottom ? box : null;
  };
  const right = anchor.x1 + STEP_GAP * 2;
  const left = anchor.x0 - width - STEP_GAP * 2;
  const besideY = Math.min(anchor.y0, bottom - height);
  return (
    down(fitX(anchor.x0), anchor.y1 + STEP_GAP) ??
    (right + width <= page.width - MARGIN ? down(right, besideY) : null) ??
    (left >= MARGIN ? down(left, besideY) : null) ??
    down(MARGIN, top) ??
    down(page.width - MARGIN - width, top)
  );
}

export function markPath(b: MarkBox): string {
  const cy = middleY(b);
  const left = b.x0 - (b.leftPad ?? MARK_PADDING);
  const right = b.x1 + (b.rightPad ?? MARK_PADDING);
  const top = b.y0 - MARK_PADDING;
  const bottom = b.y1 + MARK_PADDING;
  const radius = Math.min(12, (right - left) / 2, (bottom - top) / 2 - 3);
  return [
    `M ${left} ${cy - 3} L ${left} ${top + radius}`,
    `Q ${left} ${top} ${left + radius} ${top} L ${right - radius} ${top}`,
    `Q ${right} ${top} ${right} ${top + radius} L ${right} ${bottom - radius}`,
    `Q ${right} ${bottom} ${right - radius} ${bottom} L ${left + radius} ${bottom}`,
    `Q ${left} ${bottom} ${left} ${bottom - radius} L ${left} ${cy + 3}`,
  ].join(" ");
}
