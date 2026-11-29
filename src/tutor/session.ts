import type { Annotation, HistoryEntry, SourceHit } from "../../shared/schema.ts";
import type { LineBox } from "../doc/lines.ts";

export const MAX_HISTORY = 40;

export function pushHistory(h: HistoryEntry[], e: HistoryEntry): HistoryEntry[] {
  return [...h, e];
}

export function insertAfter(h: HistoryEntry[], anchor: HistoryEntry | null, e: HistoryEntry): HistoryEntry[] {
  const i = anchor ? h.indexOf(anchor) : -1;
  if (i < 0) return pushHistory(h, e);
  let j = i + 1;
  while (j < h.length && h[j].role === "tutor") j++;
  return [...h.slice(0, j), e, ...h.slice(j)];
}

export const historyToSend = (h: HistoryEntry[]) => h.slice(-MAX_HISTORY).filter((e) => e.text).map((e) => ({ ...e }));

export function historyToShow(h: HistoryEntry[], turns: Iterable<TurnState>): HistoryEntry[] {
  let view = h;
  for (const t of turns)
    if (t.respond && !t.finalized && t.sentences.length) view = insertAfter(view, t.entry, { role: "tutor", text: t.sentences.filter(Boolean).join(" ") });
  return view.filter((e) => e.text).map((e) => ({ ...e }));
}

export interface TurnState {
  key: number | string;
  order: number;
  utterance: string;
  page: number;
  capture?: { at: number; focusStrokeId?: string };
  abort?: AbortController;
  respond: boolean | null;
  sentences: string[];
  played: Set<number>;
  done: boolean;
  cancelled: boolean;
  finalized: boolean;
  entry: HistoryEntry | null;
  source?: SourceHit | null;
  lines: LineBox[];
  pending: Annotation[];
  voiced: boolean;
  wrote?: string;
}

let created = 0;
export const newTurn = (key: number | string, utterance = ""): TurnState => ({
  key,
  order: ++created,
  utterance,
  page: 0,
  respond: null,
  sentences: [],
  played: new Set(),
  done: false,
  cancelled: false,
  finalized: false,
  entry: null,
  lines: [],
  pending: [],
  voiced: false,
});

export function tutorEntry(t: TurnState, h: { text: string; interrupted: boolean }): HistoryEntry | null {
  if (!h.text && !t.wrote) return null;
  return { role: "tutor", text: h.text || "…", ...(h.interrupted ? { interrupted: true } : {}), ...(t.wrote ? { wrote: t.wrote } : {}) };
}

export function heard(t: TurnState, cut: { seq: number | null; played: number } | null, cancelled = false): { text: string; interrupted: boolean } {
  const parts: string[] = [];
  let interrupted = false;
  for (let seq = 0; seq < t.sentences.length; seq++) {
    const s = t.sentences[seq];
    if (s === undefined) continue;
    if (t.played.has(seq)) {
      parts.push(s);
      continue;
    }
    interrupted = true;
    if (cut?.seq === seq) {
      const words = s.split(/\s+/);
      const n = Math.floor(words.length * cut.played);
      if (n > 0) parts.push(`${words.slice(0, n).join(" ")}…`);
      break;
    }
  }
  return { text: parts.join(" "), interrupted: interrupted || ((cut !== null || cancelled) && !t.done) };
}
