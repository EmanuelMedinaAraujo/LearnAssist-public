import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  summary: string | null;
  changed_at: string;
  summary_at: string | null;
  created_at: string;
}
export interface DocRow {
  id: string;
  folder_id: string;
  name: string;
  pages: number;
  chunks: number;
  created_at: string;
}
export interface ChunkRow {
  key: string;
  doc_id: string;
  source: string;
  page: number;
  title: string;
  text: string;
  caption: string | null;
  figure: number;
  context: string | null;
}

export const dataDir = () => process.env.RAG_DATA_DIR ?? "data";
export const now = () => new Date().toISOString();

let db: DatabaseSync | null = null;
export function rag(): DatabaseSync {
  if (db) return db;
  mkdirSync(dataDir(), { recursive: true });
  db = new DatabaseSync(join(dataDir(), "library.db"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY, parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE, name TEXT NOT NULL,
      summary TEXT, changed_at TEXT NOT NULL, summary_at TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS folders_parent ON folders(parent_id);
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY, folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE, name TEXT NOT NULL,
      pages INTEGER, chunks INTEGER, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      source TEXT NOT NULL, page INTEGER NOT NULL, title TEXT, text TEXT,
      caption TEXT, figure INTEGER DEFAULT 0, context TEXT);
    CREATE INDEX IF NOT EXISTS chunks_doc ON chunks(doc_id);
    CREATE INDEX IF NOT EXISTS documents_folder ON documents(folder_id);
  `);
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

export function subtree(folderId: string): string[] {
  return (
    rag()
      .prepare("WITH RECURSIVE t(id) AS (SELECT id FROM folders WHERE id = ? UNION ALL SELECT f.id FROM folders f JOIN t ON f.parent_id = t.id) SELECT id FROM t")
      .all(folderId) as { id: string }[]
  ).map((r) => r.id);
}

export function ancestors(folderId: string): string[] {
  return (
    rag()
      .prepare("WITH RECURSIVE t(id, parent_id) AS (SELECT id, parent_id FROM folders WHERE id = ? UNION ALL SELECT f.id, f.parent_id FROM folders f JOIN t ON f.id = t.parent_id) SELECT id FROM t")
      .all(folderId) as { id: string }[]
  ).map((r) => r.id);
}

export function touch(folderId: string) {
  const t = now();
  for (const id of ancestors(folderId)) rag().prepare("UPDATE folders SET changed_at = ? WHERE id = ?").run(t, id);
}

export function documentsIn(folderIds: string[]): string[] {
  if (!folderIds.length) return [];
  const rows = rag()
    .prepare(`SELECT id FROM documents WHERE folder_id IN (${folderIds.map(() => "?").join(",")}) ORDER BY id`)
    .all(...folderIds) as { id: string }[];
  return rows.map((r) => r.id);
}

export function vectorKeys(docIds: string[]): string[] {
  const select = rag().prepare("SELECT key FROM chunks WHERE doc_id = ? ORDER BY id");
  return docIds.flatMap((id) => (select.all(id) as { key: string }[]).map((r) => r.key));
}

export function chunksByKeys(keys: string[]): Map<string, ChunkRow> {
  if (!keys.length) return new Map();
  const rows = rag()
    .prepare(`SELECT key, doc_id, source, page, title, text, caption, figure, context FROM chunks WHERE key IN (${keys.map(() => "?").join(",")})`)
    .all(...keys) as unknown as ChunkRow[];
  return new Map(rows.map((r) => [r.key, r]));
}
