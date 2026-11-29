export interface LibFolder {
  id: string;
  parent_id: string | null;
  name: string;
  summary: string | null;
  stale: boolean;
  docs: number;
  total_docs: number;
}
export interface LibDoc {
  id: string;
  folder_id: string;
  name: string;
  pages: number;
  figures: number;
  created_at: string;
}
export interface Library {
  folders: LibFolder[];
  documents: LibDoc[];
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}
const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export const getLibrary = async () => json<Library>(await fetch("/api/library"));
export const createFolder = async (name: string, parent_id: string | null) => json<LibFolder>(await send("POST", "/api/folders", { name, parent_id }));
export const renameFolder = async (id: string, name: string) => json<LibFolder>(await send("PATCH", `/api/folders/${id}`, { name }));
export const deleteFolder = async (id: string) => void (await json(await send("DELETE", `/api/folders/${id}`)));
export const deleteDoc = async (id: string) => void (await json(await send("DELETE", `/api/documents/${id}`)));

export async function uploadDoc(folderId: string, file: File): Promise<{ doc: LibDoc; figures: number; ms: number }> {
  return json(await fetch(`/api/folders/${folderId}/documents?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "content-type": "application/pdf" }, body: file }));
}

export function pathOf(lib: Library, id: string | null): LibFolder[] {
  const byId = new Map(lib.folders.map((f) => [f.id, f]));
  const out: LibFolder[] = [];
  for (let f = id ? byId.get(id) : undefined; f; f = f.parent_id ? byId.get(f.parent_id) : undefined) out.unshift(f);
  return out;
}

const KEY = "learnassist.folder";
const OLD_COURSE_KEY = "learnassist.course";
const NONE = "none";

export function savedFolder(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function saveFolder(id: string | null, onPurpose = true) {
  try {
    if (id || onPurpose) localStorage.setItem(KEY, id ?? NONE);
    else localStorage.removeItem(KEY);
    localStorage.removeItem(OLD_COURSE_KEY);
  } catch {
  }
}

export function resolveFolder(lib: Library, saved: string | null): string | null {
  if (saved === NONE) return null;
  if (saved && lib.folders.some((f) => f.id === saved)) return saved;
  let old: string | null = null;
  try {
    old = localStorage.getItem(OLD_COURSE_KEY);
  } catch {
  }
  const top = lib.folders.filter((f) => !f.parent_id);
  if (!old) return top.length === 1 ? top[0].id : null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "");
  return lib.folders.find((f) => !f.parent_id && norm(f.name) === norm(old!))?.id ?? null;
}
