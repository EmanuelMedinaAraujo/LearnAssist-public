import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { drawStroke, drawTutorText, hitStroke, uid } from "../doc/ink.ts";
import { markPath, type MarkBox } from "../doc/lines.ts";
import { palm } from "../doc/pencil.ts";
import { renderBlank, renderPage } from "../doc/pdf.ts";
import { POINTER_COLOR, type InkPoint, type PageMeta, type Stroke, type Tool } from "../doc/types.ts";

export interface PageCanvases {
  pdf: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  scale: number;
}

export interface PageMark {
  id: string;
  page: number;
  box: MarkBox;
}

export const MARK_MS = 6000;
const MARK_FADE_DELAY_MS = 4400;
const MARK_FADE_OPACITIES = [1, 0.5, 1 / 3, 0.25];
const WRITE_MS_PER_CHAR = 110;

interface Props {
  meta: PageMeta;
  number: number;
  pdf: PDFDocumentProxy | null;
  strokes: Stroke[];
  thinking: boolean;
  marks: PageMark[];
  tool: Tool;
  penColor: string;
  scroller: React.RefObject<HTMLDivElement | null>;
  onStroke: (s: Stroke) => void;
  onErase: (ids: string[], gesture: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onActive: (page: number) => void;
  register: (page: number, c: PageCanvases | null) => void;
}

const PEN_SIZE = 2.4;
const POINTER_SIZE = 14;
const ERASER_RADIUS = 8;
const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
let penSeen = false;

export function PageView({ meta, number, pdf, strokes, thinking, marks, tool, penColor, scroller, onStroke, onErase, onUndo, onRedo, onActive, register }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const [cssW, setCssW] = useState(0);
  const live = useRef<Stroke | null>(null);
  const liveId = useRef<number | null>(null);
  const pan = useRef<{ y: number; top: number } | null>(null);
  const eraseGesture = useRef("");
  const touches = useRef(new Map<number, { x: number; y: number; t: number }>());
  const tap = useRef<{ max: number; start: number; moved: boolean } | null>(null);
  const frame = useRef(0);
  const redrawRef = useRef(() => {});
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const fit = () => {
      const parent = el.parentElement!;
      const cs = getComputedStyle(parent);
      const inner = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setCssW(Math.max(200, Math.min(inner, 980)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement!);
    return () => ro.disconnect();
  }, []);

  const cssScale = cssW / meta.width;
  const devScale = cssScale * DPR();

  useEffect(() => {
    if (!cssW || !pdfRef.current) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    const canvas = pdfRef.current;
    (async () => {
      if (pdf && meta.source !== null) {
        const page = await pdf.getPage(meta.source + 1);
        if (cancelled) return;
        task = renderPage(page, canvas, devScale);
        await task.promise;
      } else renderBlank(canvas, meta, devScale);
    })().catch((e) => cancelled || console.error("render failed", e));
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, meta, cssW, devScale]);

  useEffect(() => {
    if (!cssW || !inkRef.current || !pdfRef.current) return;
    inkRef.current.width = Math.round(meta.width * devScale);
    inkRef.current.height = Math.round(meta.height * devScale);
    redraw();
    register(meta.id, { pdf: pdfRef.current, ink: inkRef.current, scale: devScale });
    return () => register(meta.id, null);
  }, [cssW, devScale, meta]);

  useEffect(() => redraw(), [strokes]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function redraw() {
    const c = inkRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    let writing = false;
    for (const s of strokesRef.current) {
      const reveal = s.tool === "tutor" ? (Date.now() - s.t) / (WRITE_MS_PER_CHAR * (s.text?.length ?? 1)) : 1;
      if (reveal < 1) {
        writing = true;
        drawTutorText(ctx, s, devScale, reveal);
      } else drawStroke(ctx, s, devScale);
    }
    if (live.current) drawStroke(ctx, live.current, devScale);
    cancelAnimationFrame(frame.current);
    if (writing) frame.current = requestAnimationFrame(() => redrawRef.current());
  }
  redrawRef.current = redraw;

  function toPage(e: { clientX: number; clientY: number; pressure: number }): InkPoint {
    const r = inkRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / cssScale, (e.clientY - r.top) / cssScale, e.pressure || 0.5];
  }

  function eraseAt(p: InkPoint) {
    const hits = strokesRef.current.filter((s) => hitStroke(s, p[0], p[1], ERASER_RADIUS)).map((s) => s.id);
    if (hits.length) onErase(hits, eraseGesture.current);
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "pen") {
      penSeen = true;
      e.preventDefault();
      palm.penDown(e.pointerId);
      pan.current = null;
      tap.current = null;
    }
    if (e.pointerType === "touch") {
      if (palm.ignoreTouch(e.width, e.height)) return;
      onActive(meta.id);
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() });
      const n = touches.current.size;
      if (n === 1) tap.current = { max: 1, start: Date.now(), moved: false };
      else if (tap.current) tap.current.max = Math.max(tap.current.max, n);
      if (n === 1) pan.current = { y: e.clientY, top: scroller.current?.scrollTop ?? 0 };
      else pan.current = null;
      return;
    }
    onActive(meta.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPage(e);
    if (tool === "eraser") {
      eraseGesture.current = `${meta.id}-${e.pointerId}-${Date.now()}`;
      return eraseAt(p);
    }
    liveId.current = e.pointerId;
    live.current = {
      id: uid(),
      page: meta.id,
      tool,
      color: tool === "pointer" ? POINTER_COLOR : penColor,
      size: tool === "pointer" ? POINTER_SIZE : PEN_SIZE,
      points: [p],
      t: Date.now(),
    };
    redraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t0 = touches.current.get(e.pointerId);
    if (t0 && tap.current && Math.hypot(e.clientX - t0.x, e.clientY - t0.y) > 14) tap.current.moved = true;
    if (pan.current && palm.penActive) pan.current = null;
    if (pan.current) {
      if (scroller.current) scroller.current.scrollTop = pan.current.top - (e.clientY - pan.current.y);
      return;
    }
    if (e.pointerType === "touch") return;
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const events = coalesced.length ? coalesced : [e.nativeEvent];
    if (tool === "eraser") {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) eraseAt(toPage(e));
      return;
    }
    if (!live.current || e.pointerId !== liveId.current) return;
    for (const ev of events) live.current.points.push(toPage(ev));
    redraw();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      touches.current.delete(e.pointerId);
      if (touches.current.size === 0 && tap.current) {
        const { max, start, moved } = tap.current;
        tap.current = null;
        if (!moved && Date.now() - start < 350 && palm.tapAllowed(start)) {
          if (max === 2) onUndo();
          else if (max === 3) onRedo();
        }
      }
    }
    if (e.pointerType === "pen") palm.penUp(e.pointerId);
    if (e.pointerType === "touch" && touches.current.size > 0) return;
    pan.current = null;
    if (e.pointerId !== liveId.current) return;
    liveId.current = null;
    const s = live.current;
    live.current = null;
    if (s && s.points.length > 0) onStroke({ ...s, t: Date.now() });
  };

  return (
    <div className="page" ref={wrapRef} data-page={meta.id} style={{ width: cssW || undefined, height: cssW ? meta.height * cssScale : undefined }}>
      <canvas ref={pdfRef} className="page-pdf" />
      <canvas
        ref={inkRef}
        className={`page-ink tool-${tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={(e) => e.pointerType === "pen" && palm.penUp(e.pointerId)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <svg className="page-marks" viewBox={`0 0 ${meta.width} ${meta.height}`} aria-hidden>
        {marks.map((m) => {
          const path = markPath(m.box);
          const maskId = `tutor-mark-${m.id}`;
          return (
            <g key={m.id} className="tutor-mark-glow">
              <mask id={maskId} x="-25%" y="-25%" width="150%" height="150%">
                {MARK_FADE_OPACITIES.map((opacity, i) => (
                  <path
                    key={i}
                    className="tutor-mark-fade"
                    d={path}
                    pathLength={1}
                    opacity={opacity}
                    style={{ animationDelay: `${MARK_FADE_DELAY_MS + i * 100}ms` }}
                  />
                ))}
              </mask>
              <path className="tutor-mark" d={path} pathLength={1} mask={`url(#${maskId})`} />
              <path className="tutor-mark-tip" d={path} pathLength={1} />
            </g>
          );
        })}
      </svg>
      <div className={`page-glow${thinking ? " on" : ""}`} aria-hidden>
        <i className="halo" />
        <i />
      </div>
      <div className="page-number">{number}</div>
    </div>
  );
}

export const usedPen = () => penSeen;
