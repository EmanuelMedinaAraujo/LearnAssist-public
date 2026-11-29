import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createFolder, deleteDoc, deleteFolder, getLibrary, pathOf, renameFolder, uploadDoc, type LibDoc, type LibFolder, type Library } from "../library.ts";
import { Icon } from "./chrome/parts.tsx";

type Upload = { key: string; folder: string; name: string; state: "waiting" | "indexing" | "done" | "error"; detail?: string };

export function LibraryPanel({ active, setActive, onClose, onLibrary }: {
  active: string | null;
  setActive: (id: string | null, onPurpose?: boolean) => void;
  onClose: () => void;
  onLibrary: (lib: Library) => void;
}) {
  const [lib, setLib] = useState<Library | null>(null);
  const [actionError, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const error = actionError ?? loadError;
  const [at, setAt] = useState<string | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ mode: "new" | "rename"; value: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const queue = useRef(Promise.resolve());
  const lastChange = useRef(Date.now());
  const onLibraryRef = useRef(onLibrary);
  onLibraryRef.current = onLibrary;

  const refresh = async () => {
    try {
      const l = await getLibrary();
      setLib(l);
      setLoadError(null);
      onLibraryRef.current(l);
      return l;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  };
  const changed = () => {
    lastChange.current = Date.now();
    return refresh();
  };
  useEffect(() => void refresh(), []);
  useEffect(() => setError(null), [at]);

  const waiting = !!lib?.folders.some((f) => f.stale && f.total_docs > 0) || uploads.some((u) => u.state === "waiting" || u.state === "indexing");
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => (Date.now() - lastChange.current < 60_000 ? void refresh() : clearInterval(t)), 2_500);
    return () => clearInterval(t);
  }, [waiting]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !naming && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, naming]);

  useEffect(() => {
    if (lib && at && !lib.folders.some((f) => f.id === at)) setAt(null);
  }, [lib, at]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    await changed();
  };

  const patch = (key: string, u: Partial<Upload>) => setUploads((all) => all.map((x) => (x.key === key ? { ...x, ...u } : x)));
  const add = (files: FileList | File[] | null, folder: string) => {
    for (const file of [...(files ?? [])].filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name))) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      lastChange.current = Date.now();
      setUploads((all) => [...all, { key, folder, name: file.name, state: "waiting" }]);
      queue.current = queue.current.then(async () => {
        patch(key, { state: "indexing" });
        try {
          const r = await uploadDoc(folder, file);
          patch(key, { state: "done", detail: `${r.doc.pages} ${r.doc.pages === 1 ? "page" : "pages"}${r.figures ? `, ${r.figures} ${r.figures === 1 ? "figure" : "figures"} described` : ""} · ${(r.ms / 1000).toFixed(1)} s` });
        } catch (e) {
          patch(key, { state: "error", detail: e instanceof Error ? e.message : String(e) });
        }
        await changed();
      });
    }
  };

  const submitName = async () => {
    if (!naming) return;
    const name = naming.value.trim();
    const mode = naming.mode;
    setNaming(null);
    if (!name) return;
    await act(async () => {
      if (mode === "rename" && at) await renameFolder(at, name);
      else {
        const f = await createFolder(name, at);
        if (!at && !active) setActive(f.id);
      }
    });
  };

  const here = lib && at ? lib.folders.find((f) => f.id === at) : undefined;
  const path = lib ? pathOf(lib, at) : [];
  const subfolders = lib ? lib.folders.filter((f) => f.parent_id === at) : [];
  const docs = lib && at ? lib.documents.filter((d) => d.folder_id === at) : [];
  const activePath = lib ? pathOf(lib, active) : [];
  const usesHere = !!at && active === at;
  const coveredByActive = !!at && !usesHere && !!active && pathOf(lib!, at).some((f) => f.id === active);
  const busyHere = uploads.some((u) => u.folder === at && (u.state === "waiting" || u.state === "indexing"));

  return createPortal(
    <div className="lib-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="lib glass" role="dialog" aria-modal="true" aria-labelledby="lib-title">
        <header>
          <nav className="lib-crumbs" aria-label="Folder path">
            <button className={at ? "" : "here"} onClick={() => setAt(null)} id="lib-title">
              Lecture material
            </button>
            {path.slice(0, -1).map((f) => (
              <span key={f.id}>
                <i aria-hidden>›</i>
                <button onClick={() => setAt(f.id)}>{f.name}</button>
              </span>
            ))}
            {at && <i aria-hidden>›</i>}
          </nav>
          <button className="btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>

        {!here ? (
          <p className="lib-sub">
            {activePath.length ? (
              <>
                The tutor uses <b>{activePath.map((f) => f.name).join(" › ")}</b> when you ask a question, and talks the way your lecture does.
              </>
            ) : (
              "Make a folder for each course and add its slides and scripts. Then choose which one the tutor should use."
            )}
          </p>
        ) : (
          <div className="lib-folder-head">
            <div>
              <h2>{here.name}</h2>
              <small className="lib-summary">{subtitle(here)}</small>
            </div>
            <span className="lib-actions">
              <button className="btn" aria-label="New folder" title="New folder inside" onClick={() => setNaming({ mode: "new", value: "" })}>
                <Icon name="folderPlus" size={19} />
              </button>
              <button className="btn" aria-label={`Rename ${here.name}`} title="Rename" onClick={() => setNaming({ mode: "rename", value: here.name })}>
                <Icon name="pencil" size={19} />
              </button>
              <button className="btn" aria-label={`Delete ${here.name}`} title="Delete folder" onClick={() => setConfirm(here.id)}>
                <Icon name="trash" size={19} />
              </button>
            </span>
          </div>
        )}

        {here && confirm === here.id && (
          <div className="lib-confirm-bar" role="alert">
            <span>
              Delete “{here.name}”{here.total_docs ? ` and its ${here.total_docs} ${here.total_docs === 1 ? "document" : "documents"}` : ""}?
            </span>
            <button onClick={() => setConfirm(null)}>Keep</button>
            <button
              className="danger"
              onClick={() => {
                setConfirm(null);
                if (active && pathOf(lib!, active).some((f) => f.id === here.id)) setActive(null, false);
                setAt(here.parent_id);
                void act(() => deleteFolder(here.id));
              }}
            >
              Delete
            </button>
          </div>
        )}

        {here && (
          <button className={`lib-use ${usesHere ? "on" : ""}`} aria-pressed={usesHere} onClick={() => setActive(usesHere ? null : here.id)} disabled={coveredByActive}>
            <i className={`radio ${usesHere || coveredByActive ? "on" : ""}`} aria-hidden />
            {usesHere ? "The tutor uses this folder" : coveredByActive ? "Included: the tutor uses a folder above this one" : "Use this folder for the tutor"}
            <small>{usesHere || coveredByActive ? "with everything inside it" : here.total_docs ? `${here.total_docs} ${here.total_docs === 1 ? "document" : "documents"}, subfolders included` : "subfolders included"}</small>
          </button>
        )}

        {naming && (
          <form
            className="lib-name-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitName();
            }}
          >
            <input
              autoFocus
              value={naming.value}
              placeholder={naming.mode === "rename" ? "Folder name" : at ? "New folder, e.g. Exercises" : "New course, e.g. Numerik"}
              maxLength={80}
              onChange={(e) => setNaming({ ...naming, value: e.target.value })}
              onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNaming(null))}
              aria-label={naming.mode === "rename" ? "Folder name" : "New folder name"}
            />
            <button type="button" onClick={() => setNaming(null)}>
              Cancel
            </button>
            <button type="submit" className="primary">
              {naming.mode === "rename" ? "Rename" : "Create"}
            </button>
          </form>
        )}

        {error && (
          <p className="lib-error" role="alert">
            {error}
          </p>
        )}

        {!at ? (
          <div className="lib-head">
            <span>Courses</span>
            {!naming && (
              <button className="lib-new" onClick={() => setNaming({ mode: "new", value: "" })}>
                <Icon name="folderPlus" size={18} /> New course
              </button>
            )}
          </div>
        ) : (
          subfolders.length > 0 && (
            <div className="lib-head">
              <span>Folders</span>
            </div>
          )
        )}
        {lib && !at && subfolders.length === 0 && <p className="lib-empty">No courses yet.</p>}
        <ul className="lib-folders">
          {subfolders.map((f) => (
            <li key={f.id}>
              <button onClick={() => setAt(f.id)} aria-label={`Open ${f.name}`}>
                <Icon name="folder" size={24} />
                <span className="lib-row">
                  <span className="lib-name">
                    {f.name}
                    {(active === f.id || pathOf(lib!, active).some((a) => a.id === f.id)) && <em>{active === f.id ? "Tutor" : "Tutor inside"}</em>}
                  </span>
                  <small className="lib-summary">{subtitle(f)}</small>
                </span>
                <small className="lib-count">{f.total_docs || ""}</small>
                <i className="chev" aria-hidden>
                  ›
                </i>
              </button>
            </li>
          ))}
        </ul>

        {here && (
          <>
            <label
              className={`lib-drop ${dragging ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                add(e.dataTransfer.files, here.id);
              }}
            >
              <Icon name="import" size={24} />
              <b>Add PDFs to “{here.name}”</b>
              <small>Tap to choose, or drop slides and scripts here</small>
              <input type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => (add(e.target.files, here.id), (e.target.value = ""))} />
            </label>

            {uploads.some((u) => u.folder === here.id) && (
              <ul className="lib-uploads" aria-label="Uploads" aria-live="polite">
                {uploads
                  .filter((u) => u.folder === here.id)
                  .map((u) => (
                    <li key={u.key} data-state={u.state}>
                      <i className="lib-state" aria-hidden />
                      <span className="lib-name">{u.name}</span>
                      <small>{u.state === "waiting" ? "Waiting" : u.state === "indexing" ? "Reading the slides…" : u.detail}</small>
                    </li>
                  ))}
              </ul>
            )}

            <div className="lib-head">
              <span>
                {docs.length} {docs.length === 1 ? "document" : "documents"}
                {docs.length > 0 && <span> · {docs.reduce((n, d) => n + d.pages, 0)} pages</span>}
              </span>
            </div>
            {docs.length === 0 && !busyHere && <p className="lib-empty">No documents in this folder yet.</p>}
            <ul className="lib-docs">
              {docs.map((d) => (
                <DocRow key={d.id} d={d} confirming={confirm === d.id} ask={() => setConfirm(d.id)} keep={() => setConfirm(null)} remove={() => (setConfirm(null), void act(() => deleteDoc(d.id)))} />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}

function DocRow({ d, confirming, ask, keep, remove }: { d: LibDoc; confirming: boolean; ask: () => void; keep: () => void; remove: () => void }) {
  return (
    <li>
      <Icon name="sample" size={22} />
      <div>
        <span className="lib-name">{d.name}</span>
        <small>
          {d.pages} {d.pages === 1 ? "page" : "pages"}
          {d.figures ? ` · ${d.figures} ${d.figures === 1 ? "figure" : "figures"}` : ""} · added {added(d.created_at)}
        </small>
      </div>
      {confirming ? (
        <span className="lib-confirm">
          <button onClick={keep}>Keep</button>
          <button className="danger" onClick={remove}>
            Delete
          </button>
        </span>
      ) : (
        <button className="btn" aria-label={`Delete ${d.name}`} title="Delete" onClick={ask}>
          <Icon name="trash" size={20} />
        </button>
      )}
    </li>
  );
}

function subtitle(f: LibFolder): string {
  if (f.summary) return f.stale && f.total_docs ? `${f.summary} · updating…` : f.summary;
  return f.total_docs ? "Summarizing the contents…" : "Empty";
}

function added(sqliteUtc: string) {
  const d = new Date(sqliteUtc.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return sqliteUtc;
  const today = new Date().toDateString() === d.toDateString();
  return today ? `today, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}
