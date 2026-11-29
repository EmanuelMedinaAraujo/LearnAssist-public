import "dotenv/config";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LATENCY_N = Number(process.argv[process.argv.indexOf("--latency") + 1]) || 25;
process.env.RAG_DATA_DIR = mkdtempSync(join(tmpdir(), "rag-eval-"));
const { ingestPdf } = await import("../server/rag/ingest.ts");
const { searchFolder } = await import("../server/rag/search.ts");
const { createFolder, deleteFolder } = await import("../server/rag/folders.ts");

type Query = { id: string; q: string; lang: string; gold: { source: string; page: number }[]; category: string };
const queries: Query[] = JSON.parse(readFileSync("bench/corpus/queries.json", "utf8"));
const pdfDir = "bench/corpus/pdf";

let t = performance.now();
const bench = createFolder("Benchmark").id;
for (const f of readdirSync(pdfDir)) await ingestPdf(bench, f, new Uint8Array(readFileSync(join(pdfDir, f))));
const ingestS = (performance.now() - t) / 1000;

const rank: Record<string, number> = {};
for (const q of queries) {
  const pages = [...new Set((await searchFolder(bench, q.q, 10)).hits.map((h) => `${h.source}#${h.page}`))];
  const i = pages.findIndex((p) => q.gold.some((g) => `${g.source}#${g.page}` === p));
  rank[q.id] = i < 0 ? Infinity : i + 1;
}

const score = (qs: Query[]) => {
  const r = qs.map((q) => rank[q.id]);
  const pct = (k: number) => `${Math.round((100 * r.filter((x) => x <= k).length) / qs.length)}%`;
  return { r1: pct(1), r3: pct(3), mrr: (r.reduce((a, x) => a + (x === Infinity ? 0 : 1 / x), 0) / qs.length).toFixed(3) };
};
const total = score(queries);
console.log(`\n${queries.length} queries · ingest ${ingestS.toFixed(1)} s\n\n| | R@1 | R@3 | MRR |\n|---|---|---|---|\n| all | ${total.r1} | ${total.r3} | ${total.mrr} |`);
for (const c of [...new Set(queries.map((q) => q.category))]) {
  const qs = queries.filter((q) => q.category === c);
  const sc = score(qs);
  console.log(`| ${c} (${qs.length}) | ${sc.r1} | ${sc.r3} | ${sc.mrr} |`);
}
console.log(`\nmisses (not in top 3): ${queries.filter((q) => rank[q.id] > 3).map((q) => q.id).join(", ") || "none"}`);

const port = 8930 + Math.floor(Math.random() * 50);
const proc = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "ignore"] });
try {
  let log = "";
  proc.stdout!.on("data", (d) => (log += d));
  for (let i = 0; i < 60 && !log.includes("LearnAssist API"); i++) await new Promise((r) => setTimeout(r, 250));
  const search = (query: string) => fetch(`http://127.0.0.1:${port}/api/folders/${bench}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) }).then((r) => r.json());
  await search("warm up");
  const ms: number[] = [];
  for (const q of queries.slice(0, LATENCY_N)) {
    const t0 = performance.now();
    await search(q.q);
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`\nsearch over HTTP (${ms.length} queries): p50 ${ms[ms.length >> 1].toFixed(0)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(0)} ms`);
} finally {
  proc.kill();
  await deleteFolder(bench);
  rmSync(process.env.RAG_DATA_DIR!, { recursive: true, force: true });
}
