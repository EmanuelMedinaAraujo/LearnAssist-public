import { embed, rerank } from "./bedrock.ts";
import { getFile, nearest, pageKey } from "./s3.ts";
import { chunksByKeys, documentsIn, subtree, type ChunkRow } from "./store.ts";

export interface Snippet {
  doc_id: string;
  source: string;
  page: number;
  title: string;
  text: string;
  score: number;
  reranked: boolean;
  image: string | null;
  shown?: boolean;
}

const CANDIDATES = 20;
const IMAGE_TIMEOUT_MS = 1_000;
const BUDGET_MARGIN_MS = 200;

export const budgetMs = () => Number(process.env.RAG_BUDGET_MS ?? 2_500);

export async function searchFolder(folderId: string, query: string, k = 3, signal?: AbortSignal): Promise<{ hits: Snippet[]; ms: { embed: number; query: number; rerank: number } }> {
  const folders = subtree(folderId);
  if (!folders.length) return { hits: [], ms: { embed: 0, query: 0, rerank: 0 } };
  const t0 = performance.now();
  const [q] = await embed([{ text: query }], "query", signal);
  const t1 = performance.now();
  const searched = documentsIn(folders);
  let found = await nearest(searched, q, CANDIDATES, signal);
  const current = documentsIn(subtree(folderId));
  if (searched.some((id) => !current.includes(id))) found = await nearest(current, q, CANDIDATES, signal);
  const rows = chunksByKeys(found.map((f) => f.key));
  let top = found.filter((f) => rows.has(f.key));
  const t2 = performance.now();
  let reranked = false;
  if (top.length) {
    try {
      top = (await rerank(query, top.map((t) => rerankText(rows.get(t.key)!)), k, signal)).map((r) => ({ key: top[r.index].key, score: r.score }));
      reranked = true;
    } catch (e) {
      if (signal?.aborted) throw e;
      console.warn(`[rag] rerank failed, using vector order: ${(e as Error).message}`);
    }
  }
  const t3 = performance.now();
  const imageMs = Math.round(Math.max(0, Math.min(IMAGE_TIMEOUT_MS, budgetMs() - (t3 - t0) - BUDGET_MARGIN_MS)));
  const hits = await Promise.all(
    top.slice(0, k).map(async ({ key, score }) => {
      const c = rows.get(key)!;
      return { doc_id: c.doc_id, source: c.source, page: c.page, title: c.title, text: textOf(c), score: Number(score.toFixed(4)), reranked, image: c.figure && imageMs ? await imageOf(c, imageMs, signal) : null };
    }),
  );
  return { hits, ms: { embed: Math.round(t1 - t0), query: Math.round(t2 - t1), rerank: Math.round(t3 - t2) } };
}

const textOf = (c: ChunkRow) => [c.title, c.text, c.caption && `Figure: ${c.caption}`].filter(Boolean).join("\n");
const rerankText = (c: ChunkRow) => [textOf(c), c.context && `About this slide: ${c.context}`].filter(Boolean).join("\n");

async function imageOf(c: ChunkRow, timeoutMs: number, signal?: AbortSignal): Promise<string | null> {
  try {
    const timeout = AbortSignal.timeout(timeoutMs);
    const bytes = await getFile(pageKey(c.doc_id, c.page), signal ? AbortSignal.any([signal, timeout]) : timeout);
    return bytes ? Buffer.from(bytes).toString("base64") : null;
  } catch (e) {
    if (signal?.aborted) throw e;
    console.warn(`[rag] page image of ${c.source} p${c.page} unavailable: ${(e as Error).message}`);
    return null;
  }
}
