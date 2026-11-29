import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describeSlides, embed, readPage, type SlideForContext } from "./bedrock.ts";
import { chunkPages, extractPages } from "./chunk.ts";
import { FolderError, scheduleSummary } from "./folders.ts";
import { discard, getFile, pageKey, pdfKey, putFile, putVectors } from "./s3.ts";
import { rag, touch, vectorKeys, type DocRow } from "./store.ts";

const realWords = (t: string) => t.match(/\p{L}{2,}/gu)?.length ?? 0;
const asset = (dir: string) => join(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"), `../${dir}/`);
const PDF_OPTIONS = {
  standardFontDataUrl: asset("standard_fonts"),
  wasmUrl: asset("wasm"),
  cMapUrl: asset("cmaps"),
  cMapPacked: true,
  iccUrl: asset("iccs"),
  maxImageSize: 40_000_000,
};
const MAX_PAGES = 500;
const MAX_READ_PAGES = 150;
const QUEUE_HOLD_MS = 15 * 60_000;

type Ingested = { doc: DocRow; figures: number; ms: number };

let queue: Promise<unknown> = Promise.resolve();

export function ingestPdf(folderId: string, name: string, bytes: Uint8Array, opts = { captions: true }): Promise<Ingested> {
  let release = () => {};
  const released = new Promise<void>((r) => (release = r));
  const run = queue.then(async () => {
    const stuck = setTimeout(release, QUEUE_HOLD_MS);
    try {
      return await indexPdf(folderId, name, bytes, opts);
    } finally {
      clearTimeout(stuck);
      release();
    }
  });
  queue = released;
  return run;
}

async function indexPdf(folderId: string, name: string, bytes: Uint8Array, opts: { captions: boolean }): Promise<Ingested> {
  if (!rag().prepare("SELECT 1 FROM folders WHERE id = ?").get(folderId)) throw new NotFound("folder not found");
  const t0 = performance.now();
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), ...PDF_OPTIONS }).promise;

  const id = randomUUID();
  let committed = false;
  let figureCount = 0;
  let keys: string[] = [];
  let replaced: { id: string }[] = [];
  let replacedKeys: string[] = [];
  let doc!: DocRow;
  try {
    if (pdf.numPages > MAX_PAGES) throw new FolderError(`more than ${MAX_PAGES} pages, please split the PDF`, 400);
    const pages = await extractPages(pdf as any);
    const low = pages.filter((p) => realWords(p.text) < 12);
    if (low.length > MAX_READ_PAGES) throw new FolderError(`more than ${MAX_READ_PAGES} scanned or figure pages, please split the PDF`, 400);
    await putFile(pdfKey(id), bytes, "application/pdf");

    const scans = new Map<number, { jpeg: string; caption: string }>();
    for (let i = 0; i < low.length; i += 4) {
      const batch = [];
      for (const p of low.slice(i, i + 4)) {
        const jpeg = await renderJpeg(pdf, p.page);
        await putFile(pageKey(id, p.page), Buffer.from(jpeg, "base64"), "image/jpeg");
        batch.push({ p, jpeg, large: opts.captions ? await renderJpeg(pdf, p.page, 1600) : null });
      }
      await Promise.all(
        batch.map(async ({ p, jpeg, large }) => {
          const empty = { title: "", text: "", figure: "" };
          const read = large ? await readPage(large).catch((e) => (console.warn(`[rag] reading ${name} p${p.page}: ${e.message}`), empty)) : empty;
          if (realWords(read.text) > realWords(p.text)) {
            if (/^Page \d+$/.test(p.title) && read.title) p.title = read.title.slice(0, 120);
            p.text = read.text;
          }
          scans.set(p.page, { jpeg, caption: read.figure });
        }),
      );
    }

    const chunks = chunkPages(name, pages);
    const figures = new Map<number, { jpeg: string; caption: string }>();
    chunks.forEach((c, i) => scans.has(c.page) && figures.set(i, scans.get(c.page)!));

    const contexts = await contextsFor(
      name,
      chunks.map((c, i) => ({ id: i, page: c.page, title: c.title, text: figures.get(i)?.caption ? `${c.text}\nFigure: ${figures.get(i)!.caption}` : c.text })),
    );
    const vectors = await embed(
      chunks.map((c, i) => {
        const f = figures.get(i);
        return embedInput(name, c, f?.caption ?? null, contexts[i], f?.jpeg);
      }),
      "passage",
    );

    keys = chunks.map((_, i) => `${id}/${i}`);
    await putVectors(id, keys.map((key, i) => ({ key, vector: vectors[i] })));

    const db = rag();
    db.exec("BEGIN");
    try {
      if (!db.prepare("SELECT 1 FROM folders WHERE id = ?").get(folderId)) throw new NotFound("the folder was deleted during the upload");
      replaced = db.prepare("SELECT id FROM documents WHERE folder_id = ? AND name = ?").all(folderId, name) as { id: string }[];
      replacedKeys = vectorKeys(replaced.map((d) => d.id));
      for (const old of replaced) db.prepare("DELETE FROM documents WHERE id = ?").run(old.id);
      db.prepare("INSERT INTO documents (id, folder_id, name, pages, chunks) VALUES (?, ?, ?, ?, ?)").run(id, folderId, name, pdf.numPages, chunks.length);
      const insert = db.prepare("INSERT INTO chunks (key, doc_id, source, page, title, text, caption, figure, context) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
      chunks.forEach((c, i) => insert.run(keys[i], id, name, c.page, c.title, c.text, figures.get(i)?.caption || null, figures.has(i) ? 1 : 0, contexts[i]));
      db.exec("COMMIT");
      committed = true;
      doc = db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as unknown as DocRow;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    figureCount = figures.size;
  } finally {
    if (!committed) await discard([id], keys);
    await pdf.loadingTask.destroy();
  }
  touch(folderId);
  scheduleSummary(folderId);
  await discard(replaced.map((d) => d.id), replacedKeys);
  return { doc, figures: figureCount, ms: Math.round(performance.now() - t0) };
}

const enrichOn = () => process.env.RAG_CONTEXT !== "0";

function embedInput(name: string, c: { page: number; title: string; text: string }, caption: string | null, context: string | null, jpeg?: string) {
  const body = [`${jpeg ? `${name}, page ${c.page}: ` : ""}${c.title}. ${c.text === c.title ? "" : c.text}`.trim(), caption && `Figure: ${caption}`, context].filter(Boolean).join("\n");
  return { text: body, ...(jpeg ? { image: jpeg } : {}) };
}

async function contextsFor(name: string, items: SlideForContext[]): Promise<(string | null)[]> {
  const out: (string | null)[] = items.map(() => null);
  if (!enrichOn() || !items.length) return out;
  const outline = [...new Set(items.map((i) => i.title))];
  const batches: SlideForContext[][] = [];
  for (let i = 0; i < items.length; i += 8) batches.push(items.slice(i, i + 8));
  for (let i = 0; i < batches.length; i += 4)
    await Promise.all(
      batches.slice(i, i + 4).map(async (b) => {
        try {
          const m = await describeSlides(name, outline, b);
          for (const it of b) out[it.id] = m.get(it.id) || null;
        } catch (e) {
          console.warn(`[rag] slide descriptions for ${name} p${b[0].page}–${b.at(-1)!.page} failed: ${(e as Error).message}`);
        }
      }),
    );
  return out;
}

export async function enrichMissingContext(): Promise<number> {
  if (!enrichOn()) return 0;
  const docs = rag().prepare("SELECT DISTINCT d.id, d.name FROM documents d JOIN chunks c ON c.doc_id = d.id WHERE c.context IS NULL").all() as { id: string; name: string }[];
  for (const d of docs) {
    try {
      await enrichDocument(d);
    } catch (e) {
      console.warn(`[rag] slide descriptions for ${d.name} failed, trying again at the next start: ${(e as Error).message}`);
    }
  }
  return docs.length;
}

async function enrichDocument(d: { id: string; name: string }) {
  const rows = rag().prepare("SELECT id, key, page, title, text, caption, figure FROM chunks WHERE doc_id = ? AND context IS NULL ORDER BY id").all(d.id) as { id: number; key: string; page: number; title: string; text: string; caption: string | null; figure: number }[];
  const contexts = await contextsFor(d.name, rows.map((r, i) => ({ id: i, page: r.page, title: r.title, text: r.caption ? `${r.text}\nFigure: ${r.caption}` : r.text })));
  const done = rows.map((r, i) => ({ r, context: contexts[i] })).filter((x) => x.context);
  const jpegOf = async (r: (typeof rows)[number]) => {
    const bytes = r.figure ? await getFile(pageKey(d.id, r.page)) : null;
    return bytes ? Buffer.from(bytes).toString("base64") : undefined;
  };
  const inputs = await Promise.all(done.map(async ({ r, context }) => embedInput(d.name, r, r.caption, context, await jpegOf(r))));
  const vectors = done.length ? await embed(inputs, "passage") : [];
  const exists = () => !!rag().prepare("SELECT 1 FROM documents WHERE id = ?").get(d.id);
  if (!exists()) return;
  try {
    await putVectors(d.id, done.map(({ r }, i) => ({ key: r.key, vector: vectors[i] })));
  } finally {
    if (!exists()) await discard([], done.map(({ r }) => r.key));
  }
  if (!exists()) return;
  const update = rag().prepare("UPDATE chunks SET context = ? WHERE id = ?");
  done.forEach(({ r, context }) => update.run(context, r.id));
  const skipped = rows.length - done.length;
  if (skipped) rag().prepare("UPDATE chunks SET context = '' WHERE doc_id = ? AND context IS NULL").run(d.id);
  console.log(`[rag] slide descriptions for ${d.name}: ${done.length} added${skipped ? `, ${skipped} without` : ""}`);
}

export class NotFound extends Error {}

export async function deleteDocument(id: string): Promise<boolean> {
  const doc = rag().prepare("SELECT folder_id FROM documents WHERE id = ?").get(id) as { folder_id: string } | undefined;
  if (!doc) return false;
  const keys = vectorKeys([id]);
  rag().prepare("DELETE FROM documents WHERE id = ?").run(id);
  touch(doc.folder_id);
  scheduleSummary(doc.folder_id);
  await discard([id], keys);
  return true;
}

export function documentFile(id: string): { name: string; key: string } | null {
  const doc = rag().prepare("SELECT name FROM documents WHERE id = ?").get(id) as { name: string } | undefined;
  return doc ? { name: doc.name, key: pdfKey(id) } : null;
}

async function renderJpeg(pdf: pdfjs.PDFDocumentProxy, pageNo: number, maxSide = 1024): Promise<string> {
  await new Promise((r) => setImmediate(r));
  const page = await pdf.getPage(pageNo);
  const vp1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: maxSide / Math.max(vp1.width, vp1.height) });
  const cc = (pdf as any).canvasFactory.create(Math.round(viewport.width), Math.round(viewport.height));
  await page.render({ canvasContext: cc.context, canvas: cc.canvas, viewport } as any).promise;
  const jpeg = (cc.canvas.toBuffer("image/jpeg", 80) as Buffer).toString("base64");
  page.cleanup();
  return jpeg;
}
