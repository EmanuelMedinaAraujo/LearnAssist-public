import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Http2Server } from "node:http2";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TurnEvent, TurnRequest } from "../shared/schema.ts";
import { fakeS3, type FakeS3 } from "./fake-s3.ts";

const CONCEPTS: string[][] = [
  ["negative", "negativ"],
  ["divid", "divide", "teile", "multipl"],
  ["revers", "flip", "dreht", "sign", "symbol", "zeichen"],
  ["interval", "intervall", "bracket", "klammer"],
  ["discriminant", "quadratic", "nullstellen", "roots"],
  ["distance", "absolute", "betrag", "abstand"],
  ["check", "test value", "probe"],
  ["number line", "zahlenstrahl", "circle", "kreis"],
  ["geometric", "series", "reihe", "halves"],
];
const fakeVector = (text: string, image: boolean) => {
  const t = text.toLowerCase();
  const v: number[] = CONCEPTS.map((w) => (w.some((x) => t.includes(x)) ? 1 : 0));
  if (image) v[7] = 1;
  v.push(0.05);
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{3,}/gu) ?? []);

const calls: { path: string; body: any }[] = [];
let failRerank = false;
let skipDescriptions = false;
let failEmbed = false;
let describeDelayMs = 0;
let questionsAsString = false;
const FIGURE_READ = { title: "", text: "Figure 1", figure: "A number line from -8 to 2 with an open circle at -4 and the part to the left shaded." };
let nextRead: { title: string; text: string; figure: string } = FIGURE_READ;
let server: Http2Server;
let s3: FakeS3;
const dataDir = mkdtempSync(join(tmpdir(), "rag-"));

before(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const path = decodeURIComponent(req.url!);
    const send = (o: unknown, status = 200) => (res.writeHead(status, { "content-type": "application/json" }), res.end(JSON.stringify(o)));
    const text = (t: string) => send({ output: { message: { role: "assistant", content: [{ text: t }] } } });
    const body = JSON.parse(raw);
    calls.push({ path, body });
    if (path === "/model/eu.cohere.embed-v4:0/invoke" && failEmbed) return send({ message: "embedding down" }, 400);
    if (path === "/model/eu.cohere.embed-v4:0/invoke")
      return send({ embeddings: { float: body.inputs.map((i: any) => fakeVector(i.content.filter((p: any) => p.type === "text").map((p: any) => p.text).join(" "), i.content.some((p: any) => p.type === "image_url"))) } });
    if (path === "/model/cohere.rerank-v3-5:0/invoke") {
      if (failRerank) return send({ message: "boom" }, 500);
      const q = words(body.query);
      const scored = body.documents.map((d: string, index: number) => ({ index, relevance_score: [...words(d)].filter((w) => q.has(w)).length / (q.size || 1) }));
      return send({ results: scored.sort((a: any, b: any) => b.relevance_score - a.relevance_score).slice(0, body.top_n) });
    }
    const sys: string = body.system?.[0]?.text ?? "";
    if (sys.startsWith("You index lecture slides")) {
      if (describeDelayMs) await new Promise((r) => setTimeout(r, describeDelayMs));
      if (questionsAsString) return text(JSON.stringify([{ id: 0, about: "only the about text", questions: "how?" }]));
      const ids = [...String(body.messages[0].content[0].text).matchAll(/--- id (\d+)/g)].map((m) => Number(m[1]));
      return text(JSON.stringify(skipDescriptions ? [] : ids.map((id) => ({ id, about: `plain words for item ${id}`, questions: ["how do I check this?"] }))));
    }
    if (sys.startsWith("You read pages")) return text(JSON.stringify(nextRead));
    if (sys.startsWith("You write the subtitle")) {
      const input: string = body.messages[0].content[0].text;
      return text(input.includes("Subfolders:") ? '"Inequalities and their exercises."' : "Inequalities, interval notation and quadratics.");
    }
    send({ message: `unexpected call ${path}` }, 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  s3 = await fakeS3();
  Object.assign(process.env, { S3_BASE_URL: s3.url, RAG_BUCKET: "test-bucket", BEDROCK_BASE_URL: base, RAG_DATA_DIR: dataDir, RAG_SUMMARY_DELAY_MS: "60000", RAG_MIN_SCORE: "0.1", RAG_SHOW_SCORE: "0.3" });
});
after(() => {
  server.close();
  s3.close();
  rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  calls.length = 0;
  failRerank = false;
  skipDescriptions = false;
  nextRead = FIGURE_READ;
  failEmbed = false;
  describeDelayMs = 0;
  questionsAsString = false;
  s3?.fail.clear();
  s3?.slow.clear();
  if (s3) {
    s3.queries.length = 0;
    s3.interruptPut = undefined;
    s3.beforeQuery = undefined;
    s3.stallBody = false;
    s3.gets.length = 0;
  }
});

const { chunkPages, extractPages } = await import("../server/rag/chunk.ts");
const { ingestPdf, deleteDocument, enrichMissingContext, NotFound } = await import("../server/rag/ingest.ts");
const { createFolder, renameFolder, deleteFolder, library, flushSummaries, FolderError } = await import("../server/rag/folders.ts");
const { searchFolder } = await import("../server/rag/search.ts");
const { rag } = await import("../server/rag/store.ts");
const { discard, nearest, putVectors } = await import("../server/rag/s3.ts");
const vectorsOf = (docId: string) => [...s3.vectors.keys()].filter((k) => k.startsWith(`${docId}/`)).length;
const filesOf = () => new Set(s3.objects.keys());
const stored = () => ({ files: filesOf(), vectors: new Set(s3.vectors.keys()) });
const { shorten } = await import("../server/rag/bedrock.ts");
const { courseSection, tutorUserText } = await import("../server/prompts.ts");
const { runTurn, pickPassages, asksForMaterial } = await import("../server/pipeline.ts");
type Deps = import("../server/pipeline.ts").Deps;
const LECTURE = new Uint8Array(readFileSync("tests/fixtures/lecture.pdf"));
const lecturePages = async () => extractPages((await pdfjs.getDocument({ data: LECTURE.slice() }).promise) as any);
const folder = (id: string) => library().folders.find((f) => f.id === id)!;

describe("extract + chunk", () => {
  test("one text per slide, title first, slide numbers dropped", async () => {
    const pages = await lecturePages();
    assert.equal(pages.length, 8);
    assert.equal(pages[1].title, "Multiplying or dividing by a negative number");
    assert.match(pages[1].text, /direction of the inequality symbol reverses/);
    assert.doesNotMatch(pages[1].text, /^2$/m);
  });
  test("short slides are one chunk; long pages are windows with overlap and a title prefix", async () => {
    assert.equal(chunkPages("L.pdf", await lecturePages()).length, 8);
    const long = chunkPages("script.pdf", [{ page: 1, title: "Script", text: Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ") }], 120, 30);
    assert.equal(long.length, 3);
    assert.ok(long[1].text.startsWith("Script: w90 "));
  });
});

describe("prompt", () => {
  test("no passages → prompt unchanged; passages are cited by source + slide", () => {
    assert.equal(courseSection([]), "");
    const req = { utterance: "why?", lang: "en", page_number: 1, focus_kind: "none", history: [] } as unknown as TurnRequest;
    const text = tutorUserText(req, [{ doc_id: "d", source: "L.pdf", page: 4, title: "Interval notation", text: "interval notation", score: 1, reranked: true, image: null }]);
    assert.match(text, /\[L\.pdf, slide 4\] interval notation/);
    assert.match(text, /never state the rule or the answer/);
    assert.doesNotMatch(text, /★|is linked below/, "nothing shown → no pointer to a card");
    assert.match(text, /Never say you cannot read or see their slides/);
    assert.equal(tutorUserText(req, []), tutorUserText(req), "no folder → prompt unchanged");
    assert.match(tutorUserText(req, [], true), /slides are connected to this app, but nothing in them matches/, "folder chosen, nothing fits: the tutor still knows the slides are there");
    const shown = tutorUserText(req, [{ doc_id: "d", source: "L.pdf", page: 4, title: "Interval notation", text: "interval notation", score: 0.8, reranked: true, image: null, shown: true }]);
    assert.match(shown, /★ \[L\.pdf, slide 4\]/);
    assert.match(shown, /never say you cannot show slides/);
    assert.match(shown, /slide 4 of your lecture is linked below/);
    assert.match(shown, /not on the first hint about where to look/);
  });

  test("only fitting passages reach the tutor; only a clearly fitting best one is shown", () => {
    const saved = { min: process.env.RAG_MIN_SCORE, show: process.env.RAG_SHOW_SCORE };
    delete process.env.RAG_MIN_SCORE;
    delete process.env.RAG_SHOW_SCORE;
    try {
      const h = (score: number, reranked = true) => ({ doc_id: "d", source: "L.pdf", page: 1, title: "t", text: "x", score, reranked, image: null });
      const a = pickPassages([h(0.7), h(0.3), h(0.05)]);
      assert.deepEqual(a.map((x) => [x.score, !!x.shown]), [[0.7, true], [0.3, false]]);
      assert.deepEqual(pickPassages([h(0.4), h(0.2)]).map((x) => !!x.shown), [false, false], "fitting, but not clearly → not shown");
      assert.deepEqual(pickPassages([h(0.1)]), [], "nothing fits → no lecture material in the prompt");
      assert.deepEqual(pickPassages([h(0.9, false), h(0.8, false)]).map((x) => !!x.shown), [false, false], "reranker down: scores not comparable, keep all, show none");
      assert.equal(pickPassages([h(0.28), h(0.09)], true)[0].shown, true, "asked for the slides: the best fitting one is shown even below the card bar");
      assert.ok(asksForMaterial("kannst du mir die Folie zur Konditionszahl zeigen"));
      assert.ok(asksForMaterial("can you show me my lecture on this"));
      assert.ok(!asksForMaterial("why is line two wrong"));
    } finally {
      process.env.RAG_MIN_SCORE = saved.min;
      process.env.RAG_SHOW_SCORE = saved.show;
    }
  });
});

describe("ingest", () => {
  test("chunks + one figure (rendered, captioned, embedded as image + caption); re-upload replaces; delete cleans up", async () => {
    const c1 = createFolder("Ingest test");
    const r = await ingestPdf(c1.id, "Lecture 3.pdf", LECTURE);
    assert.equal(r.doc.pages, 8);
    assert.equal(r.doc.chunks, 8);
    assert.equal(r.figures, 1);
    assert.deepEqual(s3.objects.get(`${r.doc.id}.pdf`), Buffer.from(LECTURE));
    assert.ok(s3.objects.has(`${r.doc.id}/p5.jpg`));
    assert.equal(vectorsOf(r.doc.id), 8);
    assert.match((rag().prepare("SELECT caption FROM chunks WHERE doc_id = ? AND page = 5").get(r.doc.id) as any).caption, /open circle at -4/);
    const emb = calls.find((c) => c.path.includes("embed-v4"))!;
    assert.equal(emb.body.input_type, "search_document");
    assert.ok(emb.body.inputs[4].content.some((p: any) => p.type === "image_url"), "the figure slide is embedded with its image");
    assert.equal(library().documents.find((d) => d.id === r.doc.id)!.figures, 1, "the overview shows the figure count");

    const again = await ingestPdf(c1.id, "Lecture 3.pdf", LECTURE);
    assert.equal(folder(c1.id).docs, 1, "same name in the same folder → replaced");
    assert.ok(!s3.objects.has(`${r.doc.id}.pdf`) && !s3.objects.has(`${r.doc.id}/p5.jpg`));
    assert.equal(vectorsOf(r.doc.id), 0, "the replaced document's vectors go too");
    assert.ok(await deleteDocument(again.doc.id));
    assert.equal(vectorsOf(again.doc.id), 0);
    assert.ok(![...filesOf()].some((k) => k.startsWith(again.doc.id)));
    assert.equal(folder(c1.id).docs, 0);
    assert.equal((rag().prepare("SELECT count(*) AS n FROM chunks WHERE doc_id = ?").get(again.doc.id) as any).n, 0, "chunks go with the document");
    await assert.rejects(ingestPdf("no-such-folder", "x.pdf", LECTURE), /folder not found/);
  });
});

describe("handwritten and scanned pages", () => {
  test("a page without text layer is read by the vision model: its text and heading become searchable", async () => {
    const { renderNotePage } = await import("../bench/corpus/make-handwritten.ts");
    const { NOTES } = await import("../bench/corpus/handwritten.ts");
    const { PDFDocument } = await import("pdf-lib");
    const page = NOTES[0].pages.find((p) => p.key === "geometric")!;
    const pdf = await PDFDocument.create();
    const jpg = await pdf.embedJpg(renderNotePage(page, "test"));
    pdf.addPage([595.28, 841.89]).drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
    nextRead = { title: "Geometric series", text: `Geometric series ${page.lines.join(" ")}`, figure: "" };

    const f = createFolder("Handwritten");
    calls.length = 0;
    const r = await ingestPdf(f.id, "notes.pdf", await pdf.save());
    const reads = calls.filter((c) => c.body.system?.[0]?.text.startsWith("You read pages"));
    assert.equal(reads.length, 1);
    assert.ok(reads[0].body.messages[0].content.some((b: any) => b.image), "the page is sent as an image");
    const row = rag().prepare("SELECT title, text, figure FROM chunks WHERE doc_id = ?").get(r.doc.id) as any;
    assert.equal(row.title, "Geometric series", "the written heading, not 'Page 1'");
    assert.match(row.text, /1 \+ q \+ q\^2 \+ q\^3 \+ \.\.\. = 1\/\(1-q\)/);
    assert.equal(row.figure, 1, "the scan is kept as an image for the tutor");
    const emb = calls.filter((c) => c.path.includes("embed-v4")).at(-1)!;
    assert.match(emb.body.inputs[0].content[0].text, /partial sum/);
    assert.ok(emb.body.inputs[0].content.some((p: any) => p.type === "image_url"));

    const hit = (await searchFolder(f.id, "formula for the sum of a geometric series", 1)).hits[0];
    assert.equal(hit.page, 1);
    assert.equal(hit.title, "Geometric series");
    assert.ok(hit.image, "the tutor also sees the handwritten page");
  });

  test("pages with a text layer are not sent to the vision model", async () => {
    calls.length = 0;
    await ingestPdf(createFolder("Text layer").id, "Lecture 3.pdf", LECTURE);
    assert.equal(calls.filter((c) => c.body.system?.[0]?.text.startsWith("You read pages")).length, 1, "only the figure slide (page 5)");
  });
});

describe("failures during an upload", () => {
  test("a failed upload leaves no files and no document behind", async () => {
    const f = createFolder("Failing upload");
    const before = stored();
    failEmbed = true;
    await assert.rejects(ingestPdf(f.id, "Lecture 3.pdf", LECTURE), /embedding down/);
    assert.deepEqual(stored(), before);
    assert.equal(folder(f.id).docs, 0);
  });

  test("S3 or S3 Vectors failing during an upload leaves nothing behind", async () => {
    const f = createFolder("S3 down");
    for (const op of ["PutObject", "PutVectors"]) {
      const before = stored();
      s3.fail.clear();
      s3.fail.add(op);
      await assert.rejects(ingestPdf(f.id, "Lecture 3.pdf", LECTURE), new RegExp(`${op} down`));
      assert.deepEqual(stored(), before);
      assert.equal(folder(f.id).docs, 0);
    }
  });

  test("without the page image the passage is still found; without S3 Vectors the search fails", async () => {
    const f = createFolder("Search while S3 is down");
    await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    s3.fail.add("GetObject");
    const { hits } = await searchFolder(f.id, "number line open circle shaded", 3);
    assert.equal(hits[0].page, 5);
    assert.equal(hits[0].image, null);
    s3.fail.add("QueryVectors");
    await assert.rejects(searchFolder(f.id, "interval notation", 1), /QueryVectors down/);
  });

  test("vectors that could not be deleted are never searched, however many and however close", async () => {
    const f = createFolder("Leftover vectors");
    s3.fail.add("DeleteVectors");
    let latest = "";
    for (let i = 0; i < 2; i++) latest = (await ingestPdf(f.id, "Lecture 3.pdf", LECTURE)).doc.id;
    const query = "interval notation brackets";
    await putVectors("gone", Array.from({ length: 300 }, (_, i) => ({ key: `gone/${i}`, vector: fakeVector(query, false) })));
    assert.equal([...s3.vectors.values()].filter((v) => v.doc === "gone").length, 300);
    calls.length = 0;
    s3.queries.length = 0;
    const { hits } = await searchFolder(f.id, query, 1);
    assert.deepEqual(s3.queries, [[latest]]);
    assert.equal(calls.find((c) => c.path.includes("rerank"))!.body.documents.length, 8);
    assert.deepEqual([hits[0].doc_id, hits[0].page], [latest, 4]);
  });

  test("a page image that is slow to start or stalls halfway is left out before the turn budget runs out", async () => {
    const f = createFolder("Slow image");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    const image = `${r.doc.id}/p5.jpg`;
    const search = () => searchFolder(f.id, "number line open circle shaded", 3, new AbortController().signal);
    assert.equal((await search()).hits[0].image, s3.objects.get(image)!.toString("base64"));
    const saved = process.env.RAG_BUDGET_MS;
    process.env.RAG_BUDGET_MS = "800";
    try {
      for (const stall of [() => s3.slow.set("GetObject", 3_000), () => (s3.stallBody = true)]) {
        s3.slow.clear();
        s3.stallBody = false;
        stall();
        s3.gets.length = 0;
        const t0 = performance.now();
        const { hits } = await search();
        assert.ok(performance.now() - t0 < 800);
        assert.deepEqual(s3.gets, [image]);
        assert.equal(hits[0].page, 5);
        assert.equal(hits[0].image, null);
      }
      process.env.RAG_BUDGET_MS = "0";
      s3.gets.length = 0;
      assert.equal((await search()).hits[0].image, null);
      assert.deepEqual(s3.gets, [], "no time left: the image is not requested at all");
    } finally {
      if (saved === undefined) delete process.env.RAG_BUDGET_MS;
      else process.env.RAG_BUDGET_MS = saved;
    }
  });

  test("a document replaced while the vector query is running is still found", async () => {
    const f = createFolder("Replaced during search");
    await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    let latest = "";
    s3.beforeQuery = async () => (latest = (await ingestPdf(f.id, "Lecture 3.pdf", LECTURE)).doc.id);
    s3.queries.length = 0;
    const { hits } = await searchFolder(f.id, "interval notation brackets", 1);
    assert.deepEqual([hits[0]?.doc_id, hits[0]?.page], [latest, 4]);
    assert.equal(s3.queries.length, 2);
  });

  test("a document deleted during a failing backfill write leaves no vectors behind", async () => {
    const f = createFolder("Deleted during backfill");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    await enrichMissingContext();
    rag().prepare("UPDATE chunks SET context = NULL WHERE doc_id = ?").run(r.doc.id);
    s3.interruptPut = () => deleteDocument(r.doc.id);
    await enrichMissingContext();
    assert.equal(vectorsOf(r.doc.id), 0);
  });

  test("the folder deleted during the upload → not found, files removed", async () => {
    const f = createFolder("Deleted while uploading");
    const before = stored();
    describeDelayMs = 300;
    const upload = ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    await new Promise((r) => setTimeout(r, 100));
    await deleteFolder(f.id);
    await assert.rejects(upload, (e: Error) => e instanceof NotFound && /deleted during the upload/.test(e.message));
    assert.deepEqual(stored(), before);
  });

  test("a parent_id that is not a string is a client error, not a crash", () => {
    assert.throws(() => createFolder("X", 42 as unknown as string), (e: Error) => e instanceof FolderError && e.status === 400);
  });

  test("slide descriptions with questions in the wrong shape are not split into characters", async () => {
    questionsAsString = true;
    const f = createFolder("Odd descriptions");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    const row = rag().prepare("SELECT context FROM chunks WHERE doc_id = ? ORDER BY id LIMIT 1").get(r.doc.id) as { context: string };
    assert.equal(row.context, "only the about text");
  });
});

describe("app: the tutor folder choice", () => {
  test("switched off on purpose stays off; a deleted folder only clears the choice", async () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
    try {
      const { saveFolder, savedFolder } = await import("../src/library.ts");
      saveFolder("a");
      assert.equal(savedFolder(), "a");
      saveFolder(null);
      assert.equal(savedFolder(), "none");
      saveFolder(null, false);
      assert.equal(savedFolder(), null, "after deleting the folder the single course can be picked again");
    } finally {
      delete (globalThis as any).localStorage;
    }
  });
});

describe("slide descriptions", () => {
  test("written at upload, embedded and reranked with the slide, never shown as slide text", async () => {
    const f = createFolder("Descriptions");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    const row = rag().prepare("SELECT context FROM chunks WHERE doc_id = ? AND page = 2").get(r.doc.id) as { context: string };
    assert.match(row.context, /plain words for item 1 how do I check this\?/);
    const describe = calls.find((c) => c.body.system?.[0]?.text.startsWith("You index lecture slides"))!;
    assert.match(describe.body.messages[0].content[0].text, /All slide titles: Lecture 3: Linear inequalities \| Multiplying or dividing by a negative number/);
    const emb = calls.filter((c) => c.path.includes("embed-v4")).at(-1)!;
    assert.match(emb.body.inputs[1].content[0].text, /plain words for item 1/);
    calls.length = 0;
    const s = await searchFolder(f.id, "dividing by a negative number", 3);
    const rr = calls.find((c) => c.path.includes("rerank"))!;
    assert.ok(rr.body.documents.some((d: string) => d.includes("About this slide: plain words")));
    assert.ok(s.hits.every((h) => !h.text.includes("plain words")), "the tutor and the source card get the slide's own text");
  });

  test("backfill keeps the image vector when the page image cannot be loaded, and tries again later", async () => {
    const f = createFolder("Backfill without image");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    await enrichMissingContext();
    const { key } = rag().prepare("SELECT key FROM chunks WHERE doc_id = ? AND page = 5").get(r.doc.id) as { key: string };
    rag().prepare("UPDATE chunks SET context = NULL WHERE key = ?").run(key);
    const before = s3.vectors.get(key)!;
    s3.fail.add("GetObject");
    await enrichMissingContext();
    assert.equal(s3.vectors.get(key), before, "not replaced by a text-only vector");
    assert.equal((rag().prepare("SELECT context FROM chunks WHERE key = ?").get(key) as any).context, null);
    s3.fail.clear();
    calls.length = 0;
    await enrichMissingContext();
    assert.ok(calls.find((c) => c.path.includes("embed-v4"))!.body.inputs[0].content.some((p: any) => p.type === "image_url"));
    assert.match((rag().prepare("SELECT context FROM chunks WHERE key = ?").get(key) as any).context, /plain words/);
  });

  test("backfill fills missing descriptions once; a slide the model skips is not retried forever", async () => {
    const f = createFolder("Backfill");
    const r = await ingestPdf(f.id, "Lecture 3.pdf", LECTURE);
    await enrichMissingContext();
    rag().prepare("UPDATE chunks SET context = NULL WHERE doc_id = ? AND page IN (2, 3)").run(r.doc.id);
    calls.length = 0;
    await enrichMissingContext();
    assert.equal((rag().prepare("SELECT count(*) AS n FROM chunks WHERE doc_id = ? AND context IS NULL").get(r.doc.id) as any).n, 0);
    assert.equal(calls.filter((c) => c.path.includes("embed-v4"))[0].body.inputs.length, 2, "only the two missing chunks are re-embedded");
    rag().prepare("UPDATE chunks SET context = NULL WHERE doc_id = ? AND page = 4").run(r.doc.id);
    skipDescriptions = true;
    await enrichMissingContext();
    assert.equal((rag().prepare("SELECT context FROM chunks WHERE doc_id = ? AND page = 4").get(r.doc.id) as any).context, "", "marked as tried");
    calls.length = 0;
    await enrichMissingContext();
    assert.equal(calls.length, 0, "nothing left to do");
  });
});

describe("folders", () => {
  test("nesting, unique names per level, rename", () => {
    const course = createFolder("  Analysis   1 ");
    assert.equal(course.name, "Analysis 1", "whitespace normalised");
    const ex = createFolder("Exercises", course.id);
    assert.throws(() => createFolder("analysis 1"), /already a folder/);
    assert.doesNotThrow(() => createFolder("Exercises"), "same name on another level is fine");
    assert.throws(() => createFolder("Exercises", "missing"), /parent folder not found/);
    assert.throws(() => createFolder("   "), /needs a name/);
    assert.equal(renameFolder(ex.id, "Übungen").name, "Übungen");
    assert.equal(folder(ex.id).parent_id, course.id);
  });

  test("search covers the folder and its subfolders, not its siblings", async () => {
    const course = createFolder("Search scope");
    const sub = createFolder("Slides", course.id);
    const sibling = createFolder("Other course");
    await ingestPdf(sub.id, "Lecture 3.pdf", LECTURE);
    assert.equal((await searchFolder(course.id, "interval notation brackets", 1)).hits[0].page, 4, "found from the parent");
    assert.equal((await searchFolder(sub.id, "interval notation brackets", 1)).hits[0].page, 4);
    assert.deepEqual((await searchFolder(sibling.id, "interval notation brackets")).hits, []);
    assert.deepEqual((await searchFolder("missing", "x")).hits, []);
    assert.equal(folder(course.id).total_docs, 1);
    assert.equal(folder(course.id).docs, 0);
  });


  test("vectors: written and deleted in batches, merged across query batches, nearest first", async () => {
    const at = (x: number) => [x, Math.sqrt(1 - x * x)];
    const docs = Array.from({ length: 230 }, (_, i) => `doc-${i}`);
    const many = Array.from({ length: 1_200 }, (_, i) => ({ key: `bulk/${i}`, vector: at(0.1) }));
    await putVectors(docs[0], many);
    await putVectors(docs[10], [{ key: "second", vector: at(0.8) }, { key: "fourth", vector: at(0.4) }]);
    await putVectors(docs[220], [{ key: "first", vector: at(0.9) }, { key: "third", vector: at(0.6) }]);
    s3.queries.length = 0;
    const found = await nearest(docs, [1, 0], 4);
    assert.deepEqual(s3.queries.map((q) => q.length).sort((a, b) => a - b), [30, 100, 100]);
    assert.deepEqual(found.map((v) => v.key), ["first", "second", "third", "fourth"]);
    assert.ok(Math.abs(found[0].score - 0.9) < 1e-9, "score is the cosine similarity");
    await discard([], [...many.map((v) => v.key), "first", "second", "third", "fourth"]);
    assert.equal([...s3.vectors.keys()].filter((k) => k.startsWith("bulk/")).length, 0);
    assert.ok(!s3.vectors.has("first"));
  });

  test("AI subtitles: refreshed after uploads (subfolder first, then the parent); empty folders need no model call", async () => {
    await flushSummaries();
    const course = createFolder("Subtitles");
    const sub = createFolder("Slides", course.id);
    await ingestPdf(sub.id, "Lecture 3.pdf", LECTURE);
    assert.ok(folder(sub.id).stale && folder(course.id).stale, "content changed → both out of date");
    calls.length = 0;
    await flushSummaries();
    assert.equal(folder(sub.id).summary, "Inequalities, interval notation and quadratics", "trailing period removed");
    assert.equal(folder(course.id).summary, "Inequalities and their exercises", "quotes removed; made from the subfolder's subtitle");
    assert.ok(!folder(sub.id).stale && !folder(course.id).stale);
    const labelCalls = calls.filter((c) => c.body.system?.[0]?.text.startsWith("You write the subtitle"));
    const subInput: string = labelCalls[0].body.messages[0].content[0].text;
    assert.match(subInput, /Lecture 3\.pdf: Lecture 3: Linear inequalities; Multiplying or dividing by a negative number/, "slide titles go in");
    assert.doesNotMatch(subInput, /Figure 1/, "figure placeholders do not");
    assert.match(labelCalls[1].body.messages[0].content[0].text, /Subfolders:\n- Slides: Inequalities, interval notation/);

    const empty = createFolder("Empty");
    calls.length = 0;
    const { summarizeFolder } = await import("../server/rag/folders.ts");
    await summarizeFolder(empty.id);
    assert.equal(folder(empty.id).summary, null);
    assert.equal(calls.length, 0);
  });

  test("long subtitles are cut at a comma or a word, never mid-word", () => {
    assert.equal(shorten("Einführung, Matrizen, Gleichungssysteme, Fehleranalyse, Ausgleichsprobleme, Eigenwertprobleme", 80), "Einführung, Matrizen, Gleichungssysteme, Fehleranalyse, Ausgleichsprobleme…");
    assert.equal(shorten("short", 80), "short");
  });

  test("deleting a folder removes everything below it: subfolders, documents, chunks, files", async () => {
    const course = createFolder("To delete");
    const sub = createFolder("Inner", course.id);
    const r = await ingestPdf(sub.id, "Lecture 3.pdf", LECTURE);
    assert.ok(await deleteFolder(course.id));
    assert.equal(library().folders.some((f) => f.id === sub.id), false);
    assert.equal(library().documents.some((d) => d.id === r.doc.id), false);
    assert.equal((rag().prepare("SELECT count(*) AS n FROM chunks WHERE doc_id = ?").get(r.doc.id) as any).n, 0);
    assert.ok(![...filesOf()].some((k) => k.startsWith(r.doc.id)));
    assert.equal(vectorsOf(r.doc.id), 0);
    assert.equal(await deleteFolder(course.id), false);
  });
});

describe("app: library helpers", () => {
  test("folder paths and the saved tutor folder", async () => {
    const { pathOf, resolveFolder } = await import("../src/library.ts");
    const lib = { folders: [{ id: "a", parent_id: null, name: "Numerik" }, { id: "b", parent_id: "a", name: "Übungen" }] as any, documents: [] };
    assert.deepEqual(pathOf(lib, "b").map((f) => f.name), ["Numerik", "Übungen"]);
    assert.deepEqual(pathOf(lib, null), []);
    assert.equal(resolveFolder(lib, "b"), "b");
    assert.equal(resolveFolder(lib, "deleted"), "a", "a deleted folder is dropped; the only course is used");
    assert.equal(resolveFolder(lib, "none"), null, "switched off on purpose stays off");
    const two = { folders: [...lib.folders, { id: "c", parent_id: null, name: "Analysis" }] as any, documents: [] };
    assert.equal(resolveFolder(two, null), null, "several courses: the student chooses");
  });
});

describe("in a voice turn", () => {
  let course = "";
  before(async () => {
    course = createFolder("Math 1").id;
    await ingestPdf(course, "Lecture 3.pdf", LECTURE);
  });
  const request = (over: Partial<TurnRequest> = {}): TurnRequest => ({
    utterance: "why does the sign flip when I divide by minus three", typed: false, lang: "en", voice: "Ruth:generative", page_image: "UEFHRQ==",
    focus_image: null, focus_kind: "none", page_number: 1, history: [], folder_id: course, ...over,
  });
  const fakeDeps = (prompts: string[]): Deps => ({
    gate: (async () => ({ word: "YES", use: { role: "gate", model: "fake-gate", ms: 1 } })) as unknown as Deps["gate"],
    stream: async function* (_role: string, x: { parts: { type: string; text?: string }[]; use: { current?: unknown } }) {
      prompts.push(x.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n"));
      yield "What happens when you divide by a negative number? ";
      x.use.current = { role: "tutor", model: "fake-tutor", ms: 1 };
    } as unknown as Deps["stream"],
    synthesize: (async (text: string) => ({ audio: Buffer.from(text).toString("base64"), use: { role: "tts", model: "fake-polly", ms: 1 } })) as Deps["synthesize"],
    nextAck: (async () => null) as Deps["nextAck"],
    retrieve: searchFolder,
    lengthCheck: (async () => ({ long: false, clearFocus: false })) as Deps["lengthCheck"],
    longTutor: (async () => ({ selection: "fallback", use: { role: "tutor", model: "fake-sonnet", ms: 1 } })) as Deps["longTutor"],
    point: (async () => ({ calls: [], use: { role: "pointer", model: "fake-pointer", ms: 1 } })) as Deps["point"],
  });

  test("the transcript is the query; sources event after the decision; passages reach the tutor prompt", async () => {
    const prompts: string[] = [];
    const events: TurnEvent[] = [];
    await runTurn(request(), (e) => events.push(e), { signal: new AbortController().signal, deps: fakeDeps(prompts) });
    assert.equal(calls.find((c) => c.path.includes("rerank"))!.body.query, "why does the sign flip when I divide by minus three");
    const src = events.find((e) => e.type === "sources") as Extract<TurnEvent, { type: "sources" }>;
    assert.equal(src.hits.length, 1, "only the best, clearly fitting source is shown");
    assert.equal(src.hits[0].page, 2);
    assert.equal(src.hits[0].title, "Multiplying or dividing by a negative number");
    assert.match(src.hits[0].excerpt, /direction of the inequality symbol reverses/);
    assert.ok(library().documents.some((d) => d.id === src.hits[0].doc_id));
    assert.ok(events.findIndex((e) => e.type === "gate") < events.indexOf(src));
    assert.match(prompts[0], /★ \[Lecture 3\.pdf, slide 2\]/);
    assert.match(prompts[0], /=== The student's own course material/);
  });

  test("slow retrieval never holds up the reply; a NO from the decision aborts it", async () => {
    const saved = process.env.RAG_BUDGET_MS;
    process.env.RAG_BUDGET_MS = "150";
    try {
      const signals: AbortSignal[] = [];
      const hanging = ((_f: string, _q: string, _k?: number, signal?: AbortSignal) => {
        signals.push(signal!);
        return new Promise(() => {});
      }) as unknown as Deps["retrieve"];
      const prompts: string[] = [];
      const events: TurnEvent[] = [];
      const t0 = Date.now();
      await runTurn(request(), (e) => events.push(e), { signal: new AbortController().signal, deps: { ...fakeDeps(prompts), retrieve: hanging } });
      assert.ok(Date.now() - t0 < 2_000, "answered without waiting for the lecture material");
      assert.ok(events.some((e) => e.type === "reply"));
      assert.match(prompts[0], /connected to this app, but they could not be searched/, "the tutor still knows the slides are connected");
      assert.ok(signals[0].aborted, "the slow search is cancelled");

      signals.length = 0;
      const no = { ...fakeDeps([]), retrieve: hanging, gate: (async () => ({ word: "NO", use: { role: "gate", model: "fake-gate", ms: 1 } })) as unknown as Deps["gate"] };
      process.env.RAG_BUDGET_MS = "60000";
      await runTurn(request({ utterance: "why does it flip when I divide by minus three" }), () => {}, { signal: new AbortController().signal, deps: no });
      assert.ok(signals.length === 0 || signals.every((s) => s.aborted), "a speculative search ends with the turn");
    } finally {
      if (saved === undefined) delete process.env.RAG_BUDGET_MS;
      else process.env.RAG_BUDGET_MS = saved;
    }
  });

  test("reranker down → vector order; no folder_id → no retrieval; the gate says no → no sources", async () => {
    failRerank = true;
    const r = await searchFolder(course, "brackets in interval notation");
    assert.equal(r.hits.length, 3);
    assert.equal(r.hits[0].page, 4);
    failRerank = false;
    calls.length = 0;
    const prompts: string[] = [];
    await runTurn(request({ folder_id: undefined, typed: true }), () => {}, { signal: new AbortController().signal, deps: fakeDeps(prompts) });
    assert.ok(!calls.some((c) => c.path.includes("embed-v4") || c.path.includes("rerank")));
    assert.doesNotMatch(prompts[0], /course material/);
    const deps = { ...fakeDeps([]), gate: (async () => ({ word: "NO", use: { role: "gate", model: "fake-gate", ms: 1 } })) as unknown as Deps["gate"] };
    const events: TurnEvent[] = [];
    await runTurn(request({ utterance: "minus three x is twelve okay" }), (e) => events.push(e), { signal: new AbortController().signal, deps });
    assert.ok(!events.some((e) => e.type === "sources"));
  });
});

describe("HTTP routes", () => {
  test("folders, upload (PDF only), library, search, rename, delete", async () => {
    const port = 8900 + Math.floor(Math.random() * 90);
    const proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, APP_PASSWORD: "", ACK: "0", PORT: String(port), RAG_DATA_DIR: mkdtempSync(join(tmpdir(), "rag-http-")) }, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    proc.stdout.on("data", (d) => (log += d));
    const api = `http://127.0.0.1:${port}/api`;
    const post = (path: string, body: unknown) => fetch(`${api}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      for (let i = 0; i < 60 && !log.includes("LearnAssist API"); i++) await new Promise((r) => setTimeout(r, 250));
      const course = await (await post("/folders", { name: "Numerik" })).json();
      assert.equal((await post("/folders", { name: "numerik" })).status, 409);
      const sub = await (await post("/folders", { name: "Folien", parent_id: course.id })).json();
      assert.equal((await fetch(`${api}/folders/${sub.id}/documents?name=x.pdf`, { method: "POST", body: "hello" })).status, 415);
      assert.equal((await fetch(`${api}/folders/missing/documents?name=x.pdf`, { method: "POST", body: LECTURE })).status, 404);
      const up = await fetch(`${api}/folders/${sub.id}/documents?name=Lecture%203.pdf`, { method: "POST", headers: { "content-type": "application/pdf" }, body: LECTURE });
      assert.equal(up.status, 200, "streamed: spaces keep the connection alive, then the JSON");
      const { doc } = await up.json();
      const lib = await (await fetch(`${api}/library`)).json();
      assert.deepEqual(lib.folders.map((f: any) => [f.name, f.docs, f.total_docs]).sort(), [["Folien", 1, 1], ["Numerik", 0, 1]]);
      assert.equal(lib.documents[0].folder_id, sub.id);
      const s = await (await post(`/folders/${course.id}/search`, { query: "interval notation brackets", k: 1 })).json();
      assert.equal(s.hits[0].page, 4);
      assert.equal(s.hits[0].image, undefined, "no images over this route");
      const file = await fetch(`${api}/documents/${doc.id}/file`);
      assert.equal(file.status, 200);
      assert.equal(file.headers.get("content-type"), "application/pdf");
      assert.equal((await file.arrayBuffer()).byteLength, LECTURE.byteLength);
      assert.equal((await fetch(`${api}/documents/..%2F..%2Fetc%2Fpasswd/file`)).status, 404, "only documents in the library");
      const renamed = await fetch(`${api}/folders/${sub.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Vorlesungen" }) });
      assert.equal((await renamed.json()).name, "Vorlesungen");
      assert.equal((await fetch(`${api}/documents/${doc.id}`, { method: "DELETE" })).status, 200);
      assert.equal((await fetch(`${api}/documents/${doc.id}`, { method: "DELETE" })).status, 404);
      assert.equal((await fetch(`${api}/folders/${course.id}`, { method: "DELETE" })).status, 200);
      assert.deepEqual((await (await fetch(`${api}/library`)).json()).folders, []);
    } finally {
      proc.kill();
    }
  });
});
