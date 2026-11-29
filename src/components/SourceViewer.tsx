import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RenderTask } from "pdfjs-dist";
import type { SourceHit } from "../../shared/schema.ts";
import { loadPdf, renderPage, type LoadedPdf } from "../doc/pdf.ts";
import { Icon } from "./chrome/parts.tsx";

export function SourceViewer({ source, onClose }: { source: SourceHit; onClose: () => void }) {
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [page, setPage] = useState(source.page);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    let loaded: LoadedPdf | null = null;
    fetch(`/api/documents/${encodeURIComponent(source.doc_id)}/file`)
      .then((r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "This document is no longer in the library." : `Could not load the document (HTTP ${r.status}).`);
        return r.arrayBuffer();
      })
      .then((b) => loadPdf(new Uint8Array(b)))
      .then((p) => {
        loaded = p;
        if (alive) setPdf(p);
        else void p.proxy.loadingTask.destroy();
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
      void loaded?.proxy.loadingTask.destroy();
    };
  }, [source.doc_id]);

  useEffect(() => {
    const measure = () => stage.current && setSize({ w: stage.current.clientWidth, h: stage.current.clientHeight });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    if (!pdf || !canvas.current || !size.w || !size.h) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void pdf.proxy.getPage(page).then((p) => {
      if (cancelled || !canvas.current) return;
      const vp = p.getViewport({ scale: 1 });
      const fit = Math.min(size.w / vp.width, size.h / vp.height);
      task = renderPage(p, canvas.current, fit * (window.devicePixelRatio || 1));
      canvas.current.style.width = `${Math.round(vp.width * fit)}px`;
      canvas.current.style.height = `${Math.round(vp.height * fit)}px`;
      task.promise.catch(() => {});
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page, size]);

  const pages = pdf?.pages.length ?? 0;
  const go = (n: number) => setPage((p) => Math.min(Math.max(1, p + n), pages || p));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const name = source.source.replace(/\.pdf$/i, "");
  return createPortal(
    <div className="viewer-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="viewer glass" role="dialog" aria-modal="true" aria-label={`${name}, page ${page}`}>
        <header>
          <div>
            <b>{name}</b>
            <small>{page === source.page ? `Page ${page}: ${source.title}` : `Page ${page}${pages ? ` of ${pages}` : ""}`}</small>
          </div>
          <button className="btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className="viewer-stage" ref={stage}>
          {error ? <p className="viewer-error">{error}</p> : <canvas ref={canvas} className={pdf ? "" : "loading"} aria-label={`Page ${page}`} />}
        </div>
        <footer>
          <button onClick={() => go(-1)} disabled={!pdf || page <= 1} aria-label="Previous page">
            ‹ Previous
          </button>
          <span>
            {pages ? `${page} / ${pages}` : "Loading…"}
            {page !== source.page && (
              <button className="viewer-back" onClick={() => setPage(source.page)}>
                Back to page {source.page}
              </button>
            )}
          </span>
          <button onClick={() => go(1)} disabled={!pdf || page >= pages} aria-label="Next page">
            Next ›
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
