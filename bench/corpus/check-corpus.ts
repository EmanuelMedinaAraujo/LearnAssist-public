import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPages, type PageText } from "../../server/rag/chunk.ts";
import { DECKS, SCRIPT, SCRIPT_FILE } from "./content.ts";
import { NOTES } from "./handwritten.ts";
import { makeCorpus } from "./make-corpus.ts";
import { QUERIES, type Category } from "./queries.ts";

const realWords = (t: string) => t.match(/\p{L}{2,}/gu)?.length ?? 0;
const { outDir, files } = await makeCorpus();

const pages = new Map<string, PageText[]>();
for (const f of files) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(join(outDir, f))), verbosity: 0 }).promise;
  pages.set(f, await extractPages(doc as any));
}

console.log("== files");
let total = 0;
for (const f of files) {
  const ps = pages.get(f)!;
  total += ps.length;
  const words = ps.map((p) => p.text.split(/\s+/).filter(Boolean).length);
  console.log(`${f.padEnd(40)} ${String(ps.length).padStart(3)} pages, words/page min ${Math.min(...words)} median ${words.sort((a, b) => a - b)[words.length >> 1]} max ${Math.max(...words)}`);
}
console.log(`total ${total} pages`);

for (const d of DECKS) {
  const ps = pages.get(d.file)!;
  assert.equal(ps.length, d.slides.length, `${d.file}: page count`);
  d.slides.forEach((s, i) => assert.equal(ps[i].title, s.title, `${d.file} p${i + 1} title`));
}
const script = pages.get(SCRIPT_FILE)!;
assert.equal(script.length, SCRIPT.length);
SCRIPT.forEach((p, i) => {
  for (const sec of p.sections) assert.ok(script[i].text.includes(sec.heading), `script p${i + 1} has "${sec.heading}"`);
  const w = script[i].text.split(/\s+/).filter(Boolean).length;
  assert.ok(w >= 400 && w <= 750, `script p${i + 1}: ${w} words (want ~400-700)`);
});

console.log("\n== handwritten notes (scans: no text layer)");
for (const n of NOTES) {
  const ps = pages.get(n.file)!;
  assert.equal(ps.length, n.pages.length, `${n.file}: page count`);
  ps.forEach((p, i) => assert.equal(realWords(p.text), 0, `${n.file} p${i + 1} must have no text layer`));
  console.log(`${n.file}: ${ps.length} image-only pages (${n.lang})`);
}

console.log("\n== figure slides (< 12 real words, like the image-slide heuristic)");
let figures = 0;
for (const d of DECKS)
  d.slides.forEach((s, i) => {
    if (!s.figure) return;
    figures++;
    const t = pages.get(d.file)![i].text;
    assert.ok(realWords(t) < 12, `${d.file} p${i + 1} figure has ${realWords(t)} words`);
    console.log(`${d.file} p${i + 1} (${realWords(t)} words): ${s.figure.shows}`);
  });
assert.ok(figures >= 6);

console.log("\n== queries");
const ids = new Set<string>();
for (const q of QUERIES) {
  assert.ok(!ids.has(q.id), `duplicate id ${q.id}`);
  ids.add(q.id);
  assert.ok(q.gold.length >= 1 && q.gold.length <= 2, q.id);
  for (const g of q.gold) {
    const ps = pages.get(g.source);
    assert.ok(ps, `${q.id}: unknown source ${g.source}`);
    assert.ok(g.page >= 1 && g.page <= ps!.length, `${q.id}: ${g.source} has no page ${g.page}`);
  }
}
const cats = new Map<Category, { en: number; de: number }>();
for (const q of QUERIES) {
  const c = cats.get(q.category) ?? { en: 0, de: 0 };
  c[q.lang]++;
  cats.set(q.category, c);
}
for (const [c, n] of cats) {
  console.log(`${c.padEnd(13)} ${n.en + n.de} (en ${n.en}, de ${n.de})`);
  assert.ok(n.en + n.de >= 8, `${c} needs >= 8 queries`);
}
console.log(`total ${QUERIES.length} queries (en ${QUERIES.filter((q) => q.lang === "en").length}, de ${QUERIES.filter((q) => q.lang === "de").length})`);
assert.ok(QUERIES.length >= 80);

if (process.argv.includes("--review"))
  for (const q of QUERIES) {
    console.log(`\n[${q.id}] ${q.q}`);
    for (const g of q.gold) {
      const p = pages.get(g.source)![g.page - 1];
      const fig = DECKS.find((d) => d.file === g.source)?.slides[g.page - 1]?.figure;
      console.log(`   -> ${g.source} p${g.page}: ${fig ? `[FIGURE] ${fig.shows}` : p.text.replace(/\s+/g, " ").slice(0, 160)}`);
    }
  }

console.log("\nCORPUS OK");
