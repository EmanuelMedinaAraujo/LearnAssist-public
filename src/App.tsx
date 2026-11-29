import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { FeedbackTurn } from "../shared/feedback.ts";
import { DEFAULT_VOICE, type HistoryEntry, type Lang, type PageSnapshot, type SourceHit, type TurnContext, type TurnEvent, type VoiceOption } from "../shared/schema.ts";
import { MARK_MS, PageView, type PageCanvases, type PageMark } from "./components/PageView.tsx";
import { LAYOUTS } from "./components/chrome/layouts.tsx";
import type { ChromeProps, LayoutId, ReplyText, Status } from "./components/chrome/parts.tsx";
import { downloadBytes, exportAnnotatedPdf } from "./doc/export.ts";
import { tutorFont, uid } from "./doc/ink.ts";
import { markTarget, occupied, pageLines, placeStep, promptLines, stepSize, stillThere, type LineBox } from "./doc/lines.ts";
import { loadPdf } from "./doc/pdf.ts";
import { snapshotPage } from "./doc/snapshot.ts";
import { lookingAt } from "./doc/view.ts";
import { A4, PEN_COLORS, TUTOR_COLOR, type DocState, type PageMeta, type Stroke, type Tool } from "./doc/types.ts";
import { streamTurn } from "./tutor/api.ts";
import { feedbackBody, rememberTurn } from "./tutor/feedback.ts";
import { heard, historyToSend, historyToShow, insertAfter, newTurn, pushHistory, tutorEntry, type TurnState } from "./tutor/session.ts";
import { ListenSocket } from "./voice/listen.ts";
import { MicListener, type MicState } from "./voice/mic.ts";
import { TutorVoice } from "./voice/voice.ts";
import { LibraryPanel } from "./components/LibraryPanel.tsx";
import { SourceViewer } from "./components/SourceViewer.tsx";
import { getLibrary, pathOf, resolveFolder, saveFolder, savedFolder, type Library } from "./library.ts";

const LANG: Lang = "en";
const params = new URLSearchParams(location.search);
const END_SILENCE = Number(params.get("vad")) || undefined;
const BARGE_IN = params.get("bargein") !== "0";

const isLayout = (v: string | null): v is LayoutId => v === "capsule" || v === "rail";
function initialLayout(): LayoutId {
  const q = params.get("ui");
  if (isLayout(q)) return q;
  try {
    const v = localStorage.getItem("learnassist.layout");
    if (isLayout(v)) return v;
  } catch {
  }
  return "capsule";
}

function initialLongTaskTutor(): boolean {
  try {
    return localStorage.getItem("learnassist.long-task-tutor") === "on";
  } catch {
    return false;
  }
}

function initialVoice(): string {
  try {
    return localStorage.getItem(`learnassist.voice.${LANG}`) || DEFAULT_VOICE[LANG];
  } catch {
    return DEFAULT_VOICE[LANG];
  }
}

type PageAction = { kind: "page"; page: PageMeta; after: number | null; strokes: Stroke[] };
type Action = { kind: "add"; strokes: Stroke[] } | { kind: "erase"; strokes: Stroke[]; gesture: string } | PageAction;

const blankDoc = (): DocState => ({ name: "notebook", pdfBytes: null, pages: [0, 1].map((id) => ({ id, source: null, ...A4 })), strokes: [] });

export default function App() {
  const [doc, setDoc] = useState<DocState>(blankDoc);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState<"thinking" | "speaking" | null>(null);
  const [micState, setMicState] = useState<MicState>("off");
  const [error, setError] = useState<string | null>(null);
  const [histCount, setHistCount] = useState({ undo: 0, redo: 0 });
  const [themeOverride, setThemeOverride] = useState<boolean | null>(null);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const darkMode = themeOverride ?? systemDark;

  useLayoutEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(systemTheme.matches);
    systemTheme.addEventListener("change", update);
    update();
    return () => systemTheme.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", darkMode ? "#101114" : "#e7e9ee");
  }, [darkMode]);

  const [layout, setLayoutState] = useState(initialLayout);
  const setLayout = (l: LayoutId) => {
    setLayoutState(l);
    try {
      localStorage.setItem("learnassist.layout", l);
    } catch {
    }
  };

  const [longTaskTutor, setLongTaskTutorState] = useState(initialLongTaskTutor);
  const longTaskRef = useRef(longTaskTutor);
  longTaskRef.current = longTaskTutor;
  const setLongTaskTutor = (on: boolean) => {
    setLongTaskTutorState(on);
    try {
      localStorage.setItem("learnassist.long-task-tutor", on ? "on" : "off");
    } catch {
    }
  };

  const [voiceId, setVoiceState] = useState(initialVoice);
  const voiceRef = useRef(voiceId);
  voiceRef.current = voiceId;
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [reply, setReply] = useState<ReplyText | null>(null);
  const [lines, setLines] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [glowPage, setGlowPage] = useState<number | null>(null);
  const [marks, setMarks] = useState<PageMark[]>([]);
  const silenceBelow = useRef(0);
  const holders = useRef(new Set<number | string>());
  const studentSpeaking = useRef(false);
  const updateHold = () => voice.current.hold(studentSpeaking.current || holders.current.size > 0);
  const releaseHold = (key: number | string) => {
    if (holders.current.delete(key)) updateHold();
  };
  const [feedbackOn, setFeedbackOn] = useState(false);
  const feedbackEnabled = useRef(false);
  const trace = useRef<Record<string, unknown>[]>([]);
  const turnSnapshots = useRef<FeedbackTurn<string>[]>([]);
  const dismissed = useRef<number | string | null>(null);
  const setVoice = (v: string) => {
    setVoiceState(v);
    try {
      localStorage.setItem(`learnassist.voice.${LANG}`, v);
    } catch {
    }
  };

  const [library, setLibrary] = useState<Library | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [viewing, setViewing] = useState<SourceHit | null>(null);
  const [activeFolder, setActiveFolderState] = useState<string | null>(savedFolder);
  const setActiveFolder = (id: string | null, onPurpose = true) => {
    setActiveFolderState(id);
    saveFolder(id, onPurpose);
  };
  const activeDocs = library?.folders.find((f) => f.id === activeFolder)?.total_docs ?? 0;
  const folderRef = useRef<string | null>(null);
  folderRef.current = activeDocs > 0 ? activeFolder : null;

  const scroller = useRef<HTMLDivElement>(null);
  const canvases = useRef(new Map<number, PageCanvases>());
  const activePage = useRef(0);
  const nextPageId = useRef(2);
  const revealPage = useRef<number | null>(null);
  const lastTurnAt = useRef(0);
  const lastAcceptedSnapshot = useRef(new Map<number, { order: number; at: number; focusStrokeId?: string }>());
  const history = useRef<HistoryEntry[]>([]);
  const turns = useRef(new Map<number | string, TurnState>());
  const typedCount = useRef(0);
  const listen = useRef<ListenSocket | null>(null);
  const undoStack = useRef<Action[]>([]);
  const redoStack = useRef<Action[]>([]);
  const micRef = useRef<MicListener | null>(null);
  const voice = useRef(new TutorVoice());
  const syncLines = () => setLines(historyToShow(history.current, turns.current.values()));
  const refreshBusy = () => {
    const open = [...turns.current.values()].filter((t) => t.respond && !t.done && !t.cancelled);
    setBusy(voice.current.speaking ? "speaking" : open.length ? "thinking" : null);
    setGlowPage(open.find((t) => !t.sentences.length)?.page ?? null);
  };
  voice.current.onPlayingChange = (playing) => {
    micRef.current?.setTutorSpeaking(playing);
    refreshBusy();
  };
  voice.current.onClipStarted = (tag) => {
    const t = turns.current.get(tag.turn);
    if (!t || tag.seq === null) return;
    t.voiced = true;
    annotate(t);
  };
  voice.current.onClipEnded = (tag) => {
    if (tag.seq !== null) turns.current.get(tag.turn)?.played.add(tag.seq);
  };
  const docRef = useRef(doc);
  docRef.current = doc;

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((h) => {
        feedbackEnabled.current = !!h.feedback;
        setFeedbackOn(feedbackEnabled.current);
      })
      .catch(() => setError("The LearnAssist server is not reachable."));
    fetch("/api/voices")
      .then((r) => r.json())
      .then((v: VoiceOption[]) => setVoices(v.filter((x) => x.lang === LANG)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    getLibrary().then(
      (l) => {
        setLibrary(l);
        const id = resolveFolder(l, savedFolder());
        setActiveFolderState(id);
        if (id) saveFolder(id);
      },
      () => {},
    );
  }, []);

  const openPdf = useCallback(async (bytes: Uint8Array, name: string) => {
    try {
      const loaded = await loadPdf(bytes);
      setPdf(loaded.proxy);
      setDoc({ name: name.replace(/\.pdf$/i, ""), pdfBytes: bytes, pages: loaded.pages, strokes: [] });
      nextPageId.current = loaded.pages.length;
      cutOffRef.current(true, undefined, () => true);
      lastAcceptedSnapshot.current.clear();
      setReply(null);
      history.current = [];
      syncLines();
      setMarks([]);
      trace.current = [];
      turnSnapshots.current = [];
      resetHistory();
      activePage.current = 0;
      scroller.current?.scrollTo({ top: 0 });
    } catch (e) {
      setError(`Could not open the PDF: ${e instanceof Error ? e.message : e}`);
    }
  }, []);

  const onFile = async (f: File | undefined) => {
    if (f) await openPdf(new Uint8Array(await f.arrayBuffer()), f.name);
  };
  const loadSample = async () => openPdf(new Uint8Array(await (await fetch("/sample-worksheet.pdf")).arrayBuffer()), "sample-worksheet.pdf");
  const visiblePage = (): PageMeta | undefined => {
    const pages = docRef.current.pages;
    const view = scroller.current?.getBoundingClientRect();
    if (!view) return pages[0];
    const spans = pages.map((p) => scroller.current?.querySelector(`[data-page="${p.id}"]`)?.getBoundingClientRect());
    return lookingAt(pages, spans, view, activePage.current);
  };
  const addPage = () => {
    const current = visiblePage();
    const page: PageMeta = { id: nextPageId.current++, source: null, width: current?.width ?? A4.width, height: current?.height ?? A4.height };
    revealPage.current = page.id;
    activePage.current = page.id;
    setDoc((d) => {
      const pos = d.pages.findIndex((p) => p.id === current?.id);
      const at = pos < 0 ? d.pages.length : pos + 1;
      return { ...d, pages: [...d.pages.slice(0, at), page, ...d.pages.slice(at)] };
    });
  };
  useEffect(() => {
    const id = revealPage.current;
    if (id === null) return;
    revealPage.current = null;
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-page="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [doc.pages]);

  const doExport = async () => {
    try {
      const bytes = await exportAnnotatedPdf(docRef.current, { includePointerMarks: false });
      downloadBytes(bytes, `${docRef.current.name}-annotated.pdf`);
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : e}`);
    }
  };

  const syncHist = () => setHistCount({ undo: undoStack.current.length, redo: redoStack.current.length });
  function resetHistory() {
    undoStack.current = [];
    redoStack.current = [];
    syncHist();
  }
  const record = (a: Action) => {
    undoStack.current.push(a);
    if (undoStack.current.length > 500) undoStack.current.shift();
    redoStack.current = [];
    syncHist();
  };
  const onStroke = useCallback((s: Stroke) => {
    record({ kind: "add", strokes: [s] });
    setDoc((d) => ({ ...d, strokes: [...d.strokes, s] }));
  }, []);
  const onErase = useCallback((ids: string[], gesture: string) => {
    const gone = docRef.current.strokes.filter((s) => ids.includes(s.id));
    if (!gone.length) return;
    const last = undoStack.current.at(-1);
    if (last?.kind === "erase" && last.gesture === gesture) last.strokes.push(...gone.filter((g) => !last.strokes.some((x) => x.id === g.id)));
    else record({ kind: "erase", strokes: gone, gesture });
    setDoc((d) => ({ ...d, strokes: d.strokes.filter((s) => !ids.includes(s.id)) }));
  }, []);
  const dropPage = (a: PageAction) => {
    const pages = docRef.current.pages;
    const at = pages.findIndex((p) => p.id === a.page.id);
    if (activePage.current === a.page.id) activePage.current = (pages[at + 1] ?? pages[at - 1] ?? pages[0]).id;
    cutOffRef.current(true, undefined, (t) => !!t.capture && t.page === a.page.id);
    setMarks((m) => m.filter((x) => x.page !== a.page.id));
    setDoc((d) => ({ ...d, pages: d.pages.filter((p) => p.id !== a.page.id), strokes: d.strokes.filter((s) => s.page !== a.page.id) }));
  };
  const restorePage = (a: PageAction) => {
    revealPage.current = a.page.id;
    activePage.current = a.page.id;
    setDoc((d) => {
      const pages = d.pages.filter((p) => p.id !== a.page.id);
      pages.splice(pages.findIndex((p) => p.id === a.after) + 1, 0, a.page);
      return { ...d, pages, strokes: [...d.strokes.filter((s) => s.page !== a.page.id), ...a.strokes].sort((x, y) => x.t - y.t) };
    });
  };
  const deletePage = () => {
    const d = docRef.current;
    const page = visiblePage();
    if (!page || d.pages.length < 2) return;
    const at = d.pages.indexOf(page);
    const a: PageAction = { kind: "page", page, after: d.pages[at - 1]?.id ?? null, strokes: d.strokes.filter((s) => s.page === page.id) };
    record(a);
    dropPage(a);
    const text = `Page ${at + 1} deleted. Undo brings it back.`;
    setError(text);
    setTimeout(() => setError((e) => (e === text ? null : e)), 3000);
  };
  const apply = (a: Action, inverse: boolean) => {
    if (a.kind === "page") return inverse ? dropPage(a) : restorePage(a);
    const removing = (a.kind === "add") !== inverse;
    const ids = new Set(a.strokes.map((s) => s.id));
    setDoc((d) =>
      removing
        ? { ...d, strokes: d.strokes.filter((s) => !ids.has(s.id)) }
        : { ...d, strokes: [...d.strokes.filter((s) => !ids.has(s.id)), ...a.strokes].sort((x, y) => x.t - y.t) },
    );
  };
  const undo = useCallback(() => {
    const a = undoStack.current.pop();
    if (!a) return;
    apply(a, false);
    redoStack.current.push(a);
    syncHist();
  }, []);
  const redo = useCallback(() => {
    const a = redoStack.current.pop();
    if (!a) return;
    apply(a, true);
    undoStack.current.push(a);
    syncHist();
  }, []);
  const register = useCallback((page: number, c: PageCanvases | null) => {
    if (c) canvases.current.set(page, c);
    else canvases.current.delete(page);
  }, []);

  const writeStep = (page: number, anchor: LineBox, text: string) => {
    const meta = docRef.current.pages.find((p) => p.id === page);
    if (!meta) return false;
    const measure = document.createElement("canvas").getContext("2d")!;
    let size = stepSize(anchor);
    measure.font = tutorFont(size);
    let width = measure.measureText(text).width;
    const room = meta.width - 20;
    if (width > room) {
      size *= room / width;
      width = room;
    }
    const box = placeStep(anchor, occupied(meta, docRef.current.strokes), meta, width, size);
    if (!box) return false;
    const y = (box.y0 + box.y1) / 2;
    const s: Stroke = { id: uid(), page, tool: "tutor", color: TUTOR_COLOR, size, text, points: [[box.x0, y, 0.5], [box.x1, y, 0.5]], t: Date.now() };
    docRef.current = { ...docRef.current, strokes: [...docRef.current.strokes, s] };
    onStroke(s);
    return true;
  };

  const annotate = (t: TurnState) => {
    for (const a of t.pending.splice(0)) {
      const id = a.type === "mark" ? a.line : a.after;
      const line = t.lines.find((l) => l.id === id);
      const meta = docRef.current.pages.find((p) => p.id === t.page);
      if (!line || !meta) continue;
      if (!stillThere(line, pageLines(meta, docRef.current.strokes))) continue;
      if (a.type === "write") {
        if (writeStep(t.page, line, a.text)) t.wrote = a.text;
        continue;
      }
      const box = markTarget(line, a.target, meta, docRef.current.strokes);
      if (!box) continue;
      const mark: PageMark = { id: uid(), page: t.page, box };
      setMarks((m) => [...m, mark]);
      setTimeout(() => setMarks((m) => m.filter((x) => x !== mark)), MARK_MS);
    }
  };

  const context = (turn?: TurnState): TurnContext | null => {
    const d = docRef.current;
    const page = visiblePage();
    if (!page) return null;
    const c = canvases.current.get(page.id);
    if (!c) return null;
    const at = Date.now();
    const long = !!turn && longTaskRef.current;
    const previous = lastAcceptedSnapshot.current.get(page.id);
    const focus = long ? { since: previous?.at ?? 0, focusStrokeId: previous?.focusStrokeId } : undefined;
    const { image_size: _size, longTaskStrokeId, ...snap } = snapshotPage(c, page, d.strokes, lastTurnAt.current, focus);
    const boxes = pageLines(page, d.strokes);
    if (turn) {
      turn.page = page.id;
      turn.capture = { at, focusStrokeId: longTaskStrokeId };
      turn.lines = boxes;
    }
    return { ...snap, ...(long ? { long_task_tutor: true } : {}), page_number: d.pages.indexOf(page) + 1, lang: LANG, voice: voiceRef.current, history: historyToSend(history.current), lines: promptLines(page, boxes), folder_id: folderRef.current ?? undefined };
  };

  const rememberSnapshot = (turn: number | string, captured_at: string, { page_image, focus_image, focus_kind, page_number }: PageSnapshot) => {
    if (feedbackEnabled.current) {
      turnSnapshots.current = rememberTurn(turnSnapshots.current, { turn, captured_at, page_image, focus_image, focus_kind, page_number });
    }
  };

  const finalize = (t: TurnState, cut: { seq: number | null; played: number } | null) => {
    if (t.finalized || !t.respond) return;
    t.finalized = true;
    const entry = tutorEntry(t, heard(t, cut, t.cancelled));
    if (!entry) return;
    history.current = insertAfter(history.current, t.entry, entry);
    syncLines();
    lastTurnAt.current = Date.now();
  };

  const cutOff = (abortOnServer: boolean, before?: TurnState, which: (t: TurnState) => boolean = (t) => !!t.respond) => {
    const victims = [...turns.current.values()].filter((t) => which(t) && !t.finalized && (!before || t.order < before.order));
    if (!victims.length) return;
    const keys = new Set(victims.map((t) => t.key));
    const cut = voice.current.cancel((tag) => keys.has(tag.turn));
    for (const t of victims) {
      t.cancelled = true;
      settleStudentLine(t);
      finalize(t, cut && cut.tag.turn === t.key ? { seq: cut.tag.seq, played: cut.played } : null);
      turns.current.delete(t.key);
      releaseHold(t.key);
      if (abortOnServer) {
        if (typeof t.key === "number") listen.current?.abort(t.key);
        else t.abort?.abort();
      }
    }
    setReply((r) => (r && victims.some((v) => v.key === r.key) ? { ...r, done: true } : r));
    syncLines();
    if (cut) console.info(`[turn ${cut.tag.turn}] interrupted at ${Math.round(cut.played * 100)}% of clip ${cut.tag.seq ?? "ack"}`);
    refreshBusy();
  };

  const placeStudentLine = (t: TurnState) => {
    t.entry = { role: "student", text: t.utterance };
    history.current = pushHistory(history.current, t.entry);
    syncLines();
  };
  const settleStudentLine = (t: TurnState) => {
    if (!t.entry) return;
    if (!t.entry.text) history.current = history.current.filter((e) => e !== t.entry);
    else if (t.respond === null) t.entry.addressed = false;
    syncLines();
  };

  const onTurnEvent = useCallback((key: number | string, ev: TurnEvent) => {
    const t = turns.current.get(key);
    if (!t || t.cancelled) return;
    const { data: _audio, ...logged } = ev as TurnEvent & { data?: string };
    trace.current = [...trace.current, { at: new Date().toISOString(), turn: key, ...logged }].slice(-300);
    switch (ev.type) {
      case "transcript":
        t.utterance = ev.text;
        if (t.entry) t.entry.text = ev.text;
        syncLines();
        break;
      case "gate":
        if (ev.respond && t.order < silenceBelow.current) {
          t.cancelled = true;
          turns.current.delete(key);
          if (typeof key === "number") listen.current?.abort(key);
          else t.abort?.abort();
          settleStudentLine(t);
          releaseHold(key);
          refreshBusy();
          break;
        }
        if (ev.respond || ev.stop) {
          silenceBelow.current = Math.max(silenceBelow.current, t.order);
          cutOff(true, t);
        }
        if (ev.respond && t.capture) lastAcceptedSnapshot.current.set(t.page, { order: t.order, ...t.capture });
        releaseHold(key);
        t.respond = ev.respond;
        if (!t.entry && t.utterance) placeStudentLine(t);
        if (t.entry && !ev.respond) t.entry.addressed = false;
        syncLines();
        refreshBusy();
        break;
      case "long_task_clear_focus": {
        const capture = lastAcceptedSnapshot.current.get(t.page);
        if (capture?.order === t.order) capture.focusStrokeId = undefined;
        break;
      }
      case "ack":
        voice.current.enqueue(ev.data, { turn: key, seq: null });
        break;
      case "sources":
        t.source = ev.hits[0] ?? null;
        setReply((r) => (r?.key === key ? { ...r, source: t.source } : r));
        break;
      case "sentence":
        t.sentences[ev.seq] = ev.text;
        if (dismissed.current !== key) setReply((r) => (r?.key === key ? { ...r, sentences: [...r.sentences, ev.text] } : { key, sentences: [ev.text], done: false, source: t.source ?? null }));
        syncLines();
        refreshBusy();
        break;
      case "mark":
      case "write":
        t.pending.push(ev);
        if (t.voiced) annotate(t);
        break;
      case "audio":
        voice.current.enqueue(ev.data, { turn: key, seq: ev.seq });
        break;
      case "error":
        t.pending = [];
        setError(ev.message);
        break;
      case "done":
        t.done = true;
        releaseHold(key);
        setReply((r) => (r?.key === key ? { ...r, done: true } : r));
        settleStudentLine(t);
        console.info(`[turn ${key}] "${t.utterance}" → ${t.respond ? "reply" : "no reply"} · total ${ev.total_ms} ms`, ev.marks ?? {});
        refreshBusy();
        void voice.current.idle().then(() => {
          if (!t.cancelled) annotate(t);
          finalize(t, null);
          turns.current.delete(key);
          syncLines();
          refreshBusy();
        });
        break;
    }
  }, []);

  const sendFeedback = async () => {
    const note = window.prompt("Feedback on the tutor (what was good or wrong?). Saved with this conversation.", "");
    if (note === null) return;
    const pageImage = context()?.page_image ?? null;
    try {
      const r = await fetch("/api/feedback", {
        method: "POST",
        body: feedbackBody(
          {
            note,
            history: history.current,
            events: trace.current,
            voice: voiceRef.current,
            lang: LANG,
            layout,
            long_task_tutor: longTaskTutor,
            page_url: location.origin + location.pathname,
            user_agent: navigator.userAgent,
            client_time: new Date().toISOString(),
          },
          pageImage,
          turnSnapshots.current,
        ),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setError("Feedback saved. Thanks!");
      setTimeout(() => setError((e) => (e === "Feedback saved. Thanks!" ? null : e)), 2500);
    } catch (e) {
      setError(`Could not save the feedback: ${e instanceof Error ? e.message : e}`);
    }
  };

  const askTyped = async (text: string) => {
    const capturedAt = new Date().toISOString();
    const key = `typed-${++typedCount.current}`;
    const t = newTurn(key, text);
    const ctx = context(t);
    if (!ctx) return;
    if (ctx.long_task_tutor && ctx.long_task_image) t.abort = new AbortController();
    turns.current.set(key, t);
    placeStudentLine(t);
    setError(null);
    try {
      for await (const ev of streamTurn({ ...ctx, utterance: text, typed: true }, t.abort?.signal, (req) => rememberSnapshot(key, capturedAt, req))) {
        onTurnEvent(key, ev);
      }
    } catch (e) {
      if (turns.current.has(key)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      const left = turns.current.get(key);
      if (left && !left.done && !left.cancelled) onTurnEvent(key, { type: "done", total_ms: 0 });
    }
  };
  const cutOffRef = useRef(cutOff);
  cutOffRef.current = cutOff;
  const askRef = useRef(askTyped);
  askRef.current = askTyped;
  useEffect(() => {
    (window as unknown as { learnassist: object }).learnassist = { ask: (text: string) => askRef.current(text), history: () => history.current, interrupt: () => cutOffRef.current(true) };
  }, []);

  const toggleMic = () => {
    if (listening || micRef.current) {
      micRef.current?.stop();
      micRef.current = null;
      cutOff(true, undefined, (t) => !!t.respond || typeof t.key === "number");
      holders.current.clear();
      studentSpeaking.current = false;
      updateHold();
      listen.current?.close();
      listen.current = null;
      setListening(false);
      setBusy(null);
      return;
    }
    voice.current.unlock();
    setError(null);
    const sock = new ListenSocket(
      (ev) => onTurnEvent(ev.turn, ev),
      setError,
      () => setError((e) => (e?.startsWith("Lost the connection") ? null : e)),
      (lost) => cutOff(false, undefined, (t) => lost.includes(t.key as number)),
    );
    listen.current = sock;
    let speech: number | null = null;
    const mic = new MicListener({
      onSpeechStart: (pcm) => {
        speech = sock.start(LANG, pcm);
        if (speech !== null) turns.current.set(speech, newTurn(speech));
        studentSpeaking.current = true;
        updateHold();
      },
      onSpeechAudio: (pcm) => speech !== null && sock.audio(speech, pcm),
      onSpeechEnd: (ok) => {
        const turn = speech;
        speech = null;
        studentSpeaking.current = false;
        if (turn === null) return updateHold();
        const capturedAt = new Date().toISOString();
        const t = turns.current.get(turn);
        const ctx = ok && t ? context(t) : null;
        if (!t || !ctx) {
          sock.cancel(turn);
          turns.current.delete(turn);
          updateHold();
          return;
        }
        if (sock.end(turn, ctx)) {
          rememberSnapshot(turn, capturedAt, ctx);
          placeStudentLine(t);
          holders.current.add(turn);
        } else turns.current.delete(turn);
        updateHold();
      },
      onState: setMicState,
      onError: setError,
      endSilenceMs: END_SILENCE,
      bargeIn: BARGE_IN,
      onBargeIn: () => cutOff(true),
    });
    micRef.current = mic;
    void sock.connect().catch((e) => setError(e.message));
    mic.start().then(
      () => {
        if (micRef.current !== mic) {
          mic.stop();
          sock.close();
          return;
        }
        setListening(true);
      },
      () => {
        if (micRef.current === mic) micRef.current = null;
        if (listen.current === sock) listen.current = null;
        sock.close();
      },
    );
  };
  useEffect(
    () => () => {
      micRef.current?.stop();
      listen.current?.close();
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (libraryOpen || viewing || (e.target instanceof HTMLElement && e.target.closest("input:not([type=checkbox], [type=radio], [type=range]), textarea, [contenteditable]"))) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.key === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (e.key === "p") setTool("pen");
      else if (e.key === "e") setTool("eraser");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const status: Status = !listening ? "off" : busy ?? (micState === "speech" ? "hearing" : "listening");

  const strokesByPage = useMemo(() => {
    const m = new Map<number, Stroke[]>();
    for (const st of doc.strokes) m.set(st.page, [...(m.get(st.page) ?? []), st]);
    return m;
  }, [doc.strokes]);

  const chrome: ChromeProps = {
    status,
    tool,
    penColor,
    setPen: (c) => {
      setTool("pen");
      setPenColor(c);
    },
    setEraser: () => setTool("eraser"),
    canUndo: histCount.undo > 0,
    canRedo: histCount.redo > 0,
    undo,
    redo,
    onImport: (f) => void onFile(f),
    loadSample: () => void loadSample(),
    addPage,
    deletePage,
    canDeletePage: doc.pages.length > 1,
    doExport: () => void doExport(),
    toggleMic,
    voices,
    voice: voiceId,
    setVoice,
    reply,
    sendFeedback: feedbackOn ? () => void sendFeedback() : undefined,
    dismissReply: () => {
      dismissed.current = reply?.key ?? null;
      setReply(null);
    },
    history: lines,
    historyOpen,
    toggleHistory: () => setHistoryOpen((o) => !o),
    layout,
    setLayout,
    darkMode,
    setDarkMode: setThemeOverride,
    openLibrary: () => setLibraryOpen(true),
    openSource: setViewing,
    libraryCount: activeDocs,
    libraryFolder: library ? pathOf(library, activeFolder).map((f) => f.name).join(" › ") : "",
    longTaskTutor,
    setLongTaskTutor,
  };
  const Chrome = LAYOUTS[layout];

  return (
    <div className={`app layout-${layout}`} data-state={status}>
      <main className="workspace" ref={scroller}>
        {doc.pages.map((meta, i) => (
          <PageView
            key={`${doc.name}-${meta.id}`}
            meta={meta}
            number={i + 1}
            pdf={pdf}
            strokes={strokesByPage.get(meta.id) ?? NO_STROKES}
            thinking={glowPage === meta.id}
            marks={marks.filter((m) => m.page === meta.id)}
            tool={tool}
            penColor={penColor}
            scroller={scroller}
            onStroke={onStroke}
            onErase={onErase}
            onUndo={undo}
            onRedo={redo}
            onActive={(id) => (activePage.current = id)}
            register={register}
          />
        ))}
      </main>
      <Chrome {...chrome} />
      {viewing && <SourceViewer source={viewing} onClose={() => setViewing(null)} />}
      {libraryOpen && (
        <LibraryPanel active={activeFolder} setActive={setActiveFolder} onClose={() => setLibraryOpen(false)} onLibrary={setLibrary} />
      )}
      {error && (
        <div className="toast glass" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}

const NO_STROKES: Stroke[] = [];
