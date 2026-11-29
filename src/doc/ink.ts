import { getStroke } from "perfect-freehand";
import { TUTOR_FONT, type InkPoint, type Stroke } from "./types.ts";

export function strokeToSvgPath(s: Pick<Stroke, "tool" | "size" | "points">): string {
  const realPressure = s.points.some((p) => p[2] !== 0.5 && p[2] !== 0);
  const outline = getStroke(s.points, {
    size: s.size,
    thinning: s.tool === "pointer" ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: s.tool === "pen" && !realPressure,
    last: true,
  });
  if (!outline.length) return "";
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(r(x0), r(y0), r((x0 + x1) / 2), r((y0 + y1) / 2));
      return acc;
    },
    ["M", ...outline[0].map(r), "Q"] as (string | number)[],
  );
  d.push("Z");
  return d.join(" ");
}
const r = (n: number) => Math.round(n * 100) / 100;

export const tutorFont = (size: number) => `${size * 0.95}px ${TUTOR_FONT}`;

export function drawTutorText(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, reveal = 1) {
  const [x0, y] = s.points[0];
  const width = s.points[s.points.length - 1][0] - x0;
  ctx.save();
  ctx.scale(scale, scale);
  if (reveal < 1) {
    ctx.beginPath();
    ctx.rect(x0 - s.size, y - s.size, s.size + width * reveal, s.size * 2);
    ctx.clip();
  }
  ctx.font = tutorFont(s.size);
  ctx.textBaseline = "middle";
  ctx.fillStyle = s.color;
  ctx.fillText(s.text ?? "", x0, y, width);
  ctx.restore();
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  if (s.tool === "tutor") return drawTutorText(ctx, s, scale);
  const path = strokeToSvgPath(s);
  if (!path) return;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.fillStyle = s.color;
  ctx.globalAlpha = s.tool === "pointer" ? 0.45 : 1;
  ctx.fill(new Path2D(path));
  ctx.restore();
}

export function bbox(points: InkPoint[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function unionBox(strokes: Stroke[]) {
  return bbox(strokes.flatMap((s) => s.points));
}

export function hitStroke(s: Stroke, x: number, y: number, radius: number): boolean {
  const r2 = (radius + s.size / 2) ** 2;
  for (let i = 0; i < s.points.length; i++) {
    const [px, py] = s.points[i];
    if ((px - x) ** 2 + (py - y) ** 2 < r2) return true;
    if (i > 0) {
      const [ax, ay] = s.points[i - 1];
      if (distToSegment2(x, y, ax, ay, px, py) < r2) return true;
    }
  }
  return false;
}

function distToSegment2(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  return (x - (ax + t * dx)) ** 2 + (y - (ay + t * dy)) ** 2;
}

export const uid = () => Math.random().toString(36).slice(2, 10);
