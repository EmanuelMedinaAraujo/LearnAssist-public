import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import type { HistoryEntry, SourceHit, VoiceOption } from "../../../shared/schema.ts";
import { createPortal } from "react-dom";
import { PEN_COLORS, type Tool } from "../../doc/types.ts";

export type Status = "off" | "listening" | "hearing" | "thinking" | "speaking";

export interface ChromeProps {
  status: Status;
  tool: Tool;
  penColor: string;
  setPen: (color: string) => void;
  setEraser: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  onImport: (f: File | undefined) => void;
  loadSample: () => void;
  addPage: () => void;
  deletePage: () => void;
  canDeletePage: boolean;
  doExport: () => void;
  toggleMic: () => void;
  voices: VoiceOption[];
  voice: string;
  setVoice: (id: string) => void;
  layout: LayoutId;
  setLayout: (l: LayoutId) => void;
  darkMode: boolean;
  setDarkMode: (on: boolean) => void;
  longTaskTutor: boolean;
  setLongTaskTutor: (on: boolean) => void;
  reply: ReplyText | null;
  dismissReply: () => void;
  sendFeedback?: () => void;
  history: HistoryEntry[];
  historyOpen: boolean;
  toggleHistory: () => void;
  openLibrary: () => void;
  libraryCount: number;
  libraryFolder: string;
  openSource: (s: SourceHit) => void;
}

export interface ReplyText {
  key: number | string;
  sentences: string[];
  done: boolean;
  source?: SourceHit | null;
}

export type LayoutId = "capsule" | "rail";
export const LAYOUT_NAMES: Record<LayoutId, string> = { capsule: "Floating capsule", rail: "Glass rail" };

const ICONS = {
  import: ["M12 3v11", "m7.5 9.5 4.5 4.5 4.5-4.5", "M8 8H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-2"],
  export: ["M12 14V3", "m7.5 7.5 4.5-4.5 4.5 4.5", "M8 9H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-2"],
  page: ["M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M14 3v6h6", "M12 12v6", "M9 15h6"],
  deletePage: ["M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M14 3v6h6", "M9 15h6"],
  sample: ["M4 5a2 2 0 0 1 2-2h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M8 12h8", "M8 16h5"],
  eraser: ["m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L12 20.6", "M7 21h14", "m5 11 8 8"],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
  feedback: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", "M12 7v4", "M12 14h.01"],
  close: ["M18 6 6 18", "m6 6 12 12"],
  library: ["M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z", "M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  folderPlus: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M12 10.5v5", "M9.5 13h5"],
  pencil: ["M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16z", "m13.5 6.5 4 4"],
  trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", "M10 11v6", "M14 11v6"],
  history: ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5", "M12 7v5l4 2"],
  settings: [
    "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function IconButton({ icon, label, onClick, disabled, pressed, size, className = "" }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; size?: number; className?: string }) {
  return (
    <button className={`btn ${className}`} onClick={onClick} disabled={disabled} aria-pressed={pressed} aria-label={label} title={label}>
      <Icon name={icon} size={size} />
    </button>
  );
}

export function ImportButton({ onImport }: Pick<ChromeProps, "onImport">) {
  return (
    <label className="btn" aria-label="Import PDF" title="Import PDF">
      <Icon name="import" />
      <input
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          onImport(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export function DocButtons(p: ChromeProps) {
  return (
    <>
      <ImportButton onImport={p.onImport} />
      <IconButton icon="sample" label="Open the sample worksheet" onClick={p.loadSample} />
      <IconButton icon="page" label="Add a page" onClick={p.addPage} />
      <IconButton icon="deletePage" label="Delete this page" onClick={p.deletePage} disabled={!p.canDeletePage} />
    </>
  );
}

export function LibraryButton({ openLibrary, libraryCount, libraryFolder }: Pick<ChromeProps, "openLibrary" | "libraryCount" | "libraryFolder">) {
  const label = libraryFolder ? `Lecture material: the tutor uses ${libraryFolder} (${libraryCount} ${libraryCount === 1 ? "document" : "documents"})` : "Lecture material";
  return (
    <button className="btn library" onClick={openLibrary} aria-label={label} title={label}>
      <Icon name="library" />
      {libraryCount > 0 && <small aria-hidden>{libraryCount > 99 ? "99+" : libraryCount}</small>}
    </button>
  );
}

const PEN_NAMES = ["Black pen", "Blue pen", "Red pen"];

function PenToolButton({ onSelect, ...props }: ComponentPropsWithoutRef<"button"> & { onSelect: () => void }) {
  return (
    <button
      {...props}
      type="button"
      onPointerDown={(e) => {
        if (e.pointerType === "pen" && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={(e) => {
        const button = e.currentTarget;
        if (e.pointerType !== "pen" || e.button !== 0 || !button.hasPointerCapture(e.pointerId)) return;
        if (button.contains(button.ownerDocument.elementFromPoint(e.clientX, e.clientY))) onSelect();
      }}
      onClick={(e) => {
        if ("pointerType" in e.nativeEvent && e.nativeEvent.pointerType === "pen") return;
        onSelect();
      }}
    />
  );
}

export function PenSwatches(p: ChromeProps) {
  return (
    <>
      {PEN_COLORS.map((c, i) => (
        <PenToolButton key={c} className="swatch" style={{ ["--c" as string]: c }} aria-pressed={p.tool === "pen" && p.penColor === c} aria-label={PEN_NAMES[i]} title={`${PEN_NAMES[i]} (p)`} onSelect={() => p.setPen(c)}>
          <i />
        </PenToolButton>
      ))}
      <PenToolButton className="btn" aria-pressed={p.tool === "eraser"} aria-label="Eraser (e)" title="Eraser (e)" onSelect={p.setEraser}>
        <Icon name="eraser" />
      </PenToolButton>
    </>
  );
}

export function UndoRedo(p: ChromeProps) {
  return (
    <>
      <IconButton icon="undo" label="Undo (two-finger tap)" onClick={p.undo} disabled={!p.canUndo} />
      <IconButton icon="redo" label="Redo (three-finger tap)" onClick={p.redo} disabled={!p.canRedo} />
    </>
  );
}

function usePopover(W: number, H: number) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node) && setAt(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [at]);
  const toggle = () => {
    if (at) return setAt(null);
    const r = root.current!.querySelector("button")!.getBoundingClientRect();
    const below = r.bottom + 8 + H < window.innerHeight;
    const beside = !!root.current!.closest(".c3-rail");
    setAt(
      beside
        ? { top: Math.min(window.innerHeight - H - 8, Math.max(8, r.top + r.height / 2 - H / 2)), left: r.right + 12 }
        : { top: below ? r.bottom + 8 : Math.max(8, r.top - 8 - H), left: Math.min(window.innerWidth - W - 8, Math.max(8, r.left + r.width / 2 - W / 2)) },
    );
  };
  const menu = (children: ReactNode, label: string) =>
    at &&
    createPortal(
      <div ref={pop} className="exp-menu glass" role="menu" aria-label={label} style={{ top: at.top, left: at.left, width: W }}>
        {children}
      </div>,
      document.body,
    );
  return { root, toggle, close: () => setAt(null), menu };
}

export function ExportButton(p: ChromeProps) {
  return <IconButton icon="export" label="Export PDF" onClick={p.doExport} />;
}

const ENGINE_LABEL = { generative: "Natural voices (generative)", neural: "Fast voices (neural)" } as const;

export function SettingsButton({ layout, setLayout, voices, voice, setVoice, longTaskTutor, setLongTaskTutor, darkMode, setDarkMode }: Pick<ChromeProps, "layout" | "setLayout" | "voices" | "voice" | "setVoice" | "longTaskTutor" | "setLongTaskTutor" | "darkMode" | "setDarkMode">) {
  const pop = usePopover(260, 380);
  const known = voices.some((v) => v.id === voice);
  return (
    <span ref={pop.root} className="exp">
      <IconButton icon="settings" label="Settings" onClick={pop.toggle} />
      {pop.menu(
        <>
          <div className="menu-head">Tutor voice</div>
          <select className="voice-select" value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Tutor voice">
            {!known && <option value={voice}>{voice.replace(":", " · ")}</option>}
            {(["generative", "neural"] as const).map((engine) => (
              <optgroup key={engine} label={ENGINE_LABEL[engine]}>
                {voices
                  .filter((v) => v.engine === engine)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.locale}{v.gender ? `, ${v.gender.toLowerCase()}` : ""}) · {engine === "generative" ? "natural" : "fast"}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <div className="menu-head">Layout</div>
          {(Object.keys(LAYOUT_NAMES) as LayoutId[]).map((id) => (
            <button
              key={id}
              role="menuitemradio"
              aria-checked={layout === id}
              onClick={() => {
                pop.close();
                setLayout(id);
              }}
            >
              <i className={`radio ${layout === id ? "on" : ""}`} /> {LAYOUT_NAMES[id]}
            </button>
          ))}
          <button role="menuitemcheckbox" aria-checked={darkMode} onClick={() => setDarkMode(!darkMode)}>
            <i className={`switch ${darkMode ? "on" : ""}`} /> Dark mode
          </button>
          <div className="menu-head">Long tasks</div>
          <button role="menuitemcheckbox" aria-checked={longTaskTutor} onClick={() => setLongTaskTutor(!longTaskTutor)}>
            <i className={`switch ${longTaskTutor ? "on" : ""}`} /> Stronger tutor
          </button>
          <p className="menu-note">Smarter Model for harder tasks but may take longer time</p>
        </>,
        "Settings",
      )}
    </span>
  );
}

export function ReplyBubble({ reply, dismissReply, className = "" }: Pick<ChromeProps, "reply" | "dismissReply"> & { className?: string }) {
  if (!reply || !reply.sentences.length) return null;
  let i = 0;
  return (
    <div className={`reply glass ${className}`} key={reply.key}>
      <div className="reply-text" role="status" aria-live="polite" aria-label="Tutor's reply">
        {reply.sentences.map((s, si) => (
          <span key={si} className="sentence">
            {s.split(/(\s+)/).map((w, wi) =>
              /^\s+$/.test(w) ? (
                w
              ) : (
                <span key={wi} className="word" style={{ animationDelay: `${si === reply.sentences.length - 1 ? i++ * 35 : 0}ms` }}>
                  {w}
                </span>
              ),
            )}{" "}
          </span>
        ))}
        {!reply.done && <i className="caret" aria-hidden />}
      </div>
      <IconButton icon="close" label="Close reply" onClick={dismissReply} size={14} className="close" />
    </div>
  );
}

export function HistoryPanel({ history, toggleHistory }: Pick<ChromeProps, "history" | "toggleHistory">) {
  const list = useRef<HTMLDivElement>(null);
  const last = history.at(-1)?.text;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [history.length, last]);
  return (
    <section className="history glass" aria-label="Conversation history">
      <header>
        <b>Conversation</b>
        <IconButton icon="close" label="Close history" onClick={toggleHistory} size={14} className="close" />
      </header>
      <div className="history-list" ref={list}>
        {!history.length && <p className="history-empty">Nothing said yet.</p>}
        {history.map((e, i) => (
          <p key={i} className={`line ${e.role}${e.addressed === false ? " aside" : ""}`}>
            <span className="who">{e.role === "student" ? "You" : "Tutor"}</span>
            {e.text}
            {e.interrupted && <small>interrupted</small>}
          </p>
        ))}
      </div>
    </section>
  );
}

export function HistoryButton({ historyOpen, toggleHistory, size }: Pick<ChromeProps, "historyOpen" | "toggleHistory"> & { size?: number }) {
  return <IconButton icon="history" label="Conversation history" onClick={toggleHistory} pressed={historyOpen} size={size} />;
}

export function SourceChip({ source, open }: { source: SourceHit; open: () => void }) {
  const name = source.source.replace(/\.pdf$/i, "");
  return (
    <button className="source-chip glass" onClick={open} aria-label={`Open page ${source.page} of ${name}: ${source.title}`}>
      <Icon name="library" size={20} />
      <span>
        <small>From your lecture · tap to read</small>
        <b>
          {name} · page {source.page}
        </b>
        <em>{source.title}</em>
      </span>
    </button>
  );
}

export function ReplySide(p: ChromeProps & { className: string }) {
  if (!p.historyOpen && !p.reply?.sentences.length && !p.sendFeedback) return null;
  const source = !p.historyOpen && p.reply?.sentences.length ? p.reply.source : null;
  return (
    <div className={p.className}>
      {p.historyOpen ? <HistoryPanel history={p.history} toggleHistory={p.toggleHistory} /> : <ReplyBubble reply={p.reply} dismissReply={p.dismissReply} />}
      {source && <SourceChip source={source} open={() => p.openSource(source)} />}
      {p.sendFeedback && <IconButton icon="feedback" label="Feedback: save this conversation for later" onClick={p.sendFeedback} size={16} className="feedback glass" />}
    </div>
  );
}

export function MicButton({ status, toggleMic, size = 22, className = "" }: Pick<ChromeProps, "status" | "toggleMic"> & { size?: number; className?: string }) {
  const on = status !== "off";
  return (
    <button className={`mic ${className}`} onClick={toggleMic} aria-label={on ? "Stop listening" : "Start listening"} title={on ? "Stop listening" : "Start listening"}>
      <Icon name="mic" size={size} />
    </button>
  );
}
