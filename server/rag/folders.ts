import { randomUUID } from "node:crypto";
import { labelFolder } from "./bedrock.ts";
import { discard } from "./s3.ts";
import { ancestors, documentsIn, now, rag, subtree, touch, vectorKeys, type DocRow, type FolderRow } from "./store.ts";

export class FolderError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) {
    super(message);
  }
}

export interface LibraryFolder extends FolderRow {
  docs: number;
  total_docs: number;
  stale: boolean;
}
export interface LibraryDoc extends DocRow {
  figures: number;
}

export function library(): { folders: LibraryFolder[]; documents: LibraryDoc[] } {
  const db = rag();
  const documents = db
    .prepare("SELECT d.*, (SELECT count(*) FROM chunks c WHERE c.doc_id = d.id AND c.figure = 1) AS figures FROM documents d ORDER BY d.name COLLATE NOCASE")
    .all() as unknown as LibraryDoc[];
  const rows = db.prepare("SELECT * FROM folders ORDER BY name COLLATE NOCASE").all() as unknown as FolderRow[];
  const direct = new Map<string, number>();
  for (const d of documents) direct.set(d.folder_id, (direct.get(d.folder_id) ?? 0) + 1);
  const children = new Map<string | null, FolderRow[]>();
  for (const f of rows) children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f]);
  const total = (id: string): number => (direct.get(id) ?? 0) + (children.get(id) ?? []).reduce((n, c) => n + total(c.id), 0);
  const folders = rows.map((f) => ({ ...f, docs: direct.get(f.id) ?? 0, total_docs: total(f.id), stale: !f.summary_at || f.changed_at > f.summary_at }));
  return { folders, documents };
}

const cleanName = (name: unknown) => {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!n) throw new FolderError("a folder needs a name", 400);
  return n;
};

function assertUnique(parentId: string | null, name: string, except?: string) {
  const clash = rag()
    .prepare("SELECT id FROM folders WHERE parent_id IS ? AND name = ? COLLATE NOCASE AND id IS NOT ?")
    .get(parentId, name, except ?? null);
  if (clash) throw new FolderError(`there is already a folder called "${name}" here`, 409);
}

export const folderExists = (id: string) => !!rag().prepare("SELECT 1 FROM folders WHERE id = ?").get(id);

export function createFolder(name: unknown, parentId: unknown = null): FolderRow {
  if (parentId !== null && typeof parentId !== "string") throw new FolderError("parent_id must be a folder id", 400);
  const n = cleanName(name);
  if (parentId && !rag().prepare("SELECT 1 FROM folders WHERE id = ?").get(parentId)) throw new FolderError("parent folder not found", 404);
  assertUnique(parentId, n);
  const id = randomUUID();
  const t = now();
  rag().prepare("INSERT INTO folders (id, parent_id, name, changed_at, created_at) VALUES (?, ?, ?, ?, ?)").run(id, parentId, n, t, t);
  return rag().prepare("SELECT * FROM folders WHERE id = ?").get(id) as unknown as FolderRow;
}

export function renameFolder(id: string, name: unknown): FolderRow {
  const f = rag().prepare("SELECT * FROM folders WHERE id = ?").get(id) as unknown as FolderRow | undefined;
  if (!f) throw new FolderError("folder not found", 404);
  const n = cleanName(name);
  assertUnique(f.parent_id, n, id);
  rag().prepare("UPDATE folders SET name = ? WHERE id = ?").run(n, id);
  if (f.parent_id) {
    touch(f.parent_id);
    scheduleSummary(f.parent_id);
  }
  return { ...f, name: n };
}

export async function deleteFolder(id: string): Promise<boolean> {
  const f = rag().prepare("SELECT parent_id FROM folders WHERE id = ?").get(id) as { parent_id: string | null } | undefined;
  if (!f) return false;
  const ids = subtree(id);
  const docIds = documentsIn(ids);
  const keys = vectorKeys(docIds);
  rag().prepare("DELETE FROM folders WHERE id = ?").run(id);
  if (f.parent_id) {
    touch(f.parent_id);
    scheduleSummary(f.parent_id);
  }
  if (docIds.length) await discard(docIds, keys);
  return true;
}

const timers = new Map<string, NodeJS.Timeout>();
const running = new Map<string, Promise<void>>();
const delay = () => Number(process.env.RAG_SUMMARY_DELAY_MS ?? 3_000);

export function scheduleSummary(folderId: string) {
  clearTimeout(timers.get(folderId));
  timers.set(
    folderId,
    setTimeout(() => {
      timers.delete(folderId);
      void summarizeFolder(folderId);
    }, delay()),
  );
}

export async function summarizeFolder(folderId: string): Promise<void> {
  await running.get(folderId);
  const p = (async () => {
    const f = rag().prepare("SELECT * FROM folders WHERE id = ?").get(folderId) as unknown as FolderRow | undefined;
    if (!f) return;
    const started = now();
    const input = summaryInput(f);
    try {
      const summary = input ? await labelFolder(input) : null;
      rag().prepare("UPDATE folders SET summary = ?, summary_at = ? WHERE id = ?").run(summary, started, folderId);
      if (f.parent_id) scheduleSummary(f.parent_id);
    } catch (e) {
      console.warn(`[rag] subtitle for "${f.name}" failed: ${(e as Error).message}`);
    }
  })();
  running.set(folderId, p);
  await p.finally(() => running.get(folderId) === p && running.delete(folderId));
}

function summaryInput(f: FolderRow): string | null {
  const db = rag();
  const subs = db.prepare("SELECT name, summary FROM folders WHERE parent_id = ? ORDER BY name COLLATE NOCASE").all(f.id) as { name: string; summary: string | null }[];
  const docs = db.prepare("SELECT id, name FROM documents WHERE folder_id = ? ORDER BY name COLLATE NOCASE").all(f.id) as { id: string; name: string }[];
  if (!docs.length && !subs.some((s) => s.summary)) return null;
  const lines = [`Folder: ${f.name}`];
  if (subs.length) lines.push("Subfolders:", ...subs.map((s) => `- ${s.name}${s.summary ? `: ${s.summary}` : ""}`));
  if (docs.length) {
    lines.push("Documents and their slide titles:");
    for (const d of docs) {
      const titles = (db.prepare("SELECT DISTINCT title FROM chunks WHERE doc_id = ? ORDER BY page").all(d.id) as { title: string }[])
        .map((t) => t.title)
        .filter((t) => t && !/^(figure|abbildung|page|seite)\s*\d*$/i.test(t))
        .slice(0, 25);
      lines.push(`- ${d.name}: ${titles.join("; ")}`);
    }
  }
  return lines.join("\n").slice(0, 6_000);
}

export function refreshStaleSummaries() {
  const stale = rag().prepare("SELECT id FROM folders WHERE summary_at IS NULL OR changed_at > summary_at").all() as { id: string }[];
  stale.sort((a, b) => ancestors(b.id).length - ancestors(a.id).length).forEach((f) => scheduleSummary(f.id));
  return stale.length;
}

export async function flushSummaries() {
  while (timers.size || running.size) {
    for (const [id, t] of [...timers]) {
      clearTimeout(t);
      timers.delete(id);
      await summarizeFolder(id);
    }
    await Promise.all(running.values());
  }
}
