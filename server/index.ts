import "dotenv/config";
import { Hono, type Context } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createNodeWebSocket } from "@hono/node-ws";
import { bodyLimit } from "hono/body-limit";
import { FEEDBACK_MAX_REQUEST_BYTES } from "../shared/feedback.ts";
import { DEFAULT_VOICE, validLongTaskFields, type TurnEvent, type TurnRequest } from "../shared/schema.ts";
import { access } from "./access.ts";
import { REGION, awsAuth } from "./aws.ts";
import { saveFeedback } from "./feedback.ts";
import { warmAcks } from "./fast.ts";
import { listenSession, log, validLines } from "./listen.ts";
import { models, publicError, runTurn } from "./pipeline.ts";
import { listVoices } from "./polly.ts";
import { createFolder, deleteFolder, folderExists, FolderError, library, refreshStaleSummaries, renameFolder } from "./rag/folders.ts";
import { deleteDocument, documentFile, enrichMissingContext, ingestPdf, NotFound } from "./rag/ingest.ts";
import { getFile } from "./rag/s3.ts";
import { searchFolder } from "./rag/search.ts";

const app = new Hono();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

app.use("*", access(process.env.APP_PASSWORD));

const feedbackOn = () => process.env.FEEDBACK === "1" || (process.env.NODE_ENV !== "production" && process.env.FEEDBACK !== "0");

app.get("/api/health", (c) => c.json({ ok: true, aws: awsAuth(), region: REGION, ...models(), feedback: feedbackOn(), version: process.env.APP_VERSION }));

app.post(
  "/api/feedback",
  async (c, next) => (feedbackOn() ? next() : c.json({ error: "feedback is off" }, 404)),
  bodyLimit({ maxSize: FEEDBACK_MAX_REQUEST_BYTES, onError: (c) => c.json({ error: "too large" }, 413) }),
  saveFeedback,
);

app.get("/api/voices", async (c) => c.json(await listVoices()));

const MAX_PDF = 50 * 1024 * 1024;
const folderError = (c: Context, e: unknown) =>
  e instanceof FolderError ? c.json({ error: e.message }, e.status) : e instanceof NotFound ? c.json({ error: e.message }, 404) : c.json({ error: publicError(e) }, 500);

app.get("/api/library", (c) => c.json(library()));
app.post("/api/folders", async (c) => {
  const { name, parent_id } = (await c.req.json().catch(() => ({}))) as { name?: string; parent_id?: string | null };
  try {
    return c.json(createFolder(name, parent_id ?? null), 201);
  } catch (e) {
    return folderError(c, e);
  }
});
app.patch("/api/folders/:id", async (c) => {
  const { name } = (await c.req.json().catch(() => ({}))) as { name?: string };
  try {
    return c.json(renameFolder(c.req.param("id"), name));
  } catch (e) {
    return folderError(c, e);
  }
});
app.delete("/api/folders/:id", async (c) => ((await deleteFolder(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "not found" }, 404)));
app.post("/api/folders/:id/documents", bodyLimit({ maxSize: MAX_PDF, onError: (c) => c.json({ error: "PDF larger than 50 MB" }, 413) }), async (c) => {
  const name = (c.req.query("name") ?? "").trim().slice(0, 200);
  if (!name) return c.json({ error: "?name= required" }, 400);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length) return c.json({ error: "PDF body required" }, 400);
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return c.json({ error: "not a PDF" }, 415);
  const folder = c.req.param("id");
  if (!folderExists(folder)) return c.json({ error: "folder not found" }, 404);
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(out) {
      const send = (text: string) => {
        try {
          out.enqueue(enc.encode(text));
        } catch {
        }
      };
      const ping = setInterval(() => send(" "), 10_000);
      try {
        const r = await ingestPdf(folder, name, bytes);
        console.log(`[rag] indexed ${name}: ${r.doc.pages} pages, ${r.doc.chunks} chunks, ${r.figures} figures in ${r.ms} ms`);
        send(JSON.stringify(r));
      } catch (e) {
        const status = e instanceof FolderError ? e.status : e instanceof NotFound ? 404 : 500;
        send(JSON.stringify({ error: status === 500 ? publicError(e) : (e as Error).message, status }));
      } finally {
        clearInterval(ping);
        try {
          out.close();
        } catch {
        }
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
});
app.get("/api/documents/:id/file", async (c) => {
  const f = documentFile(c.req.param("id"));
  if (!f) return c.json({ error: "not found" }, 404);
  try {
    const bytes = await getFile(f.key);
    if (!bytes) return c.json({ error: "file missing" }, 404);
    return c.body(bytes, 200, { "content-type": "application/pdf", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, "cache-control": "private, max-age=3600" });
  } catch (e) {
    return c.json({ error: publicError(e) }, 502);
  }
});
app.delete("/api/documents/:id", async (c) => ((await deleteDocument(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "not found" }, 404)));
app.post("/api/folders/:id/search", async (c) => {
  const { query, k } = (await c.req.json().catch(() => ({}))) as { query?: unknown; k?: unknown };
  if (typeof query !== "string" || !query.trim()) return c.json({ error: "query required" }, 400);
  const top = typeof k === "number" && Number.isInteger(k) ? Math.min(Math.max(k, 1), 20) : 3;
  try {
    const { hits, ms } = await searchFolder(c.req.param("id"), query.slice(0, 600), top);
    return c.json({ hits: hits.map(({ image, ...h }) => ({ ...h, figure: !!image })), ms });
  } catch (e) {
    return c.json({ error: publicError(e) }, 502);
  }
});

app.use("/api/listen", async (c, next) => {
  const origin = c.req.header("origin");
  if (process.env.NODE_ENV === "production" && origin && new URL(origin).host !== c.req.header("host")) return c.text("forbidden", 403);
  await next();
});
app.get("/api/listen", upgradeWebSocket(() => listenSession()));

let typedTurn = 0;
app.post("/api/turn", async (c) => {
  const req = (await c.req.json()) as TurnRequest;
  if (!req.utterance?.trim() || !req.page_image) return c.json({ error: "utterance and page_image are required" }, 400);
  if (req.folder_id !== undefined && typeof req.folder_id !== "string") return c.json({ error: "bad folder_id" }, 400);
  if (!validLongTaskFields(req)) return c.json({ error: "invalid long-task settings or page data" }, 400);
  if (req.lines !== undefined && !validLines(req.lines)) return c.json({ error: "bad lines" }, 400);
  const id = `typed-${++typedTurn}`;
  const abort = new AbortController();
  c.req.raw.signal.addEventListener("abort", () => abort.abort());
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      if (req.long_task_tutor === true) abort.abort();
    },
    async start(controller) {
      const enc = new TextEncoder();
      const emit = (e: TurnEvent) => {
        log(id, e);
        controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      };
      const send = (e: TurnEvent) => {
        try {
          emit(e);
        } catch {
          abort.abort();
        }
      };
      try {
        await runTurn({ ...req, typed: true }, send, { signal: abort.signal });
      } finally {
        try {
          controller.close();
        } catch {
        }
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-cache" } });
});

app.use("/pdfjs/wasm/*", serveStatic({ root: "./node_modules/pdfjs-dist", rewriteRequestPath: (path) => path.replace(/^\/pdfjs/, "") }));

if (process.env.NODE_ENV === "production") app.use("/*", serveStatic({ root: "./dist" }));

const port = Number(process.env.PORT ?? 8787);
const server = serve({ fetch: app.fetch, port }, () => {
  const m = models();
  console.log(`LearnAssist API on http://localhost:${port}`);
  console.log(`  AWS ${REGION} (${awsAuth() === "keys" ? "IAM keys from AMAZON_ACCESS_KEY" : "default credential chain"}): decision ${m.gate} · tutor ${m.tutor} · Polly · Transcribe streaming`);
  console.log(`  access: ${process.env.APP_PASSWORD ? "password required" : "open"}`);
  void warmAcks("en", DEFAULT_VOICE.en);
  if (!process.env.RAG_BUCKET) console.warn("  lecture material: RAG_BUCKET is not set, uploads and search will fail (see docs/rag.md)");
  try {
    const stale = refreshStaleSummaries();
    if (stale) console.log(`  lecture material: refreshing the AI subtitle of ${stale} folder(s)`);
    void enrichMissingContext().catch((e) => console.warn(`[rag] adding slide descriptions failed: ${publicError(e)}`));
  } catch (e) {
    console.warn(`  lecture material unavailable: ${publicError(e)}`);
  }
});
injectWebSocket(server);
