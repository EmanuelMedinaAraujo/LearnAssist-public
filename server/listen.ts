import type { WSContext } from "hono/ws";
import { validLongTaskFields, type ListenClientMessage, type ListenServerMessage, type PageLine, type TurnContext, type TurnEvent } from "../shared/schema.ts";
import { publicError, runTurn } from "./pipeline.ts";
import { STT_MODEL, Transcription } from "./transcribe.ts";

const MAX_LINES = 150;
const MAX_UTTERANCE_MS = 30_000;
const MAX_UTTERANCE_BYTES = 32_000 * 32;
const PING_MS = 25_000;

export function listenSession() {
  let tx: { turn: number; t: Transcription; bytes: number; timer: NodeJS.Timeout } | null = null;
  const turns = new Map<number, AbortController>();
  const accepted = new Set<number>();
  let newestAccepted = 0;
  let socket: WSContext | null = null;
  let ping: NodeJS.Timeout | undefined;

  const send = (turn: number, e: TurnEvent) => {
    if (socket?.readyState !== 1) return;
    try {
      socket.send(JSON.stringify({ ...e, turn } satisfies ListenServerMessage));
    } catch (err) {
      console.warn(`[turn ${turn}] send failed: ${(err as Error).message}`);
    }
  };

  function dropRecording(reason?: string) {
    if (!tx) return;
    clearTimeout(tx.timer);
    tx.t.cancel();
    if (reason) {
      console.warn(`[turn ${tx.turn}] recording dropped: ${reason}`);
      send(tx.turn, { type: "error", message: `Recording stopped: ${reason}` });
      send(tx.turn, { type: "done", total_ms: 0 });
    }
    tx = null;
  }

  async function endOfSpeech(turn: number, t: Transcription, context: TurnContext) {
    const t0 = Date.now();
    const marks: Record<string, number> = {};
    const abort = new AbortController();
    abort.signal.addEventListener("abort", () => t.cancel());
    turns.set(turn, abort);
    const emit = (e: TurnEvent) => {
      send(turn, e);
      log(turn, e);
    };
    try {
      let text: string;
      try {
        text = await t.finish();
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error(`[turn ${turn}] transcription error`, err);
          emit({ type: "error", message: publicError(err) });
        }
        return emit({ type: "done", total_ms: Date.now() - t0, marks });
      }
      if (abort.signal.aborted) return;
      marks.transcript = Date.now() - t0;
      emit({ type: "transcript", text, ms: marks.transcript });
      if (!text) {
        emit({ type: "gate", respond: false, source: "heuristic" });
        return emit({ type: "done", total_ms: Date.now() - t0, marks });
      }
      await runTurn({ ...context, utterance: text, typed: false }, emit, {
        signal: abort.signal,
        t0,
        marks,
        onStop: () => {
          newestAccepted = Math.max(newestAccepted, turn);
          for (const n of accepted) if (n < turn) turns.get(n)?.abort();
        },
        onRespond: () => {
          if (newestAccepted > turn) return false;
          newestAccepted = turn;
          for (const n of accepted) if (n < turn) turns.get(n)?.abort();
          accepted.add(turn);
          return true;
        },
      });
    } finally {
      turns.delete(turn);
      accepted.delete(turn);
    }
  }

  return {
    onOpen(_e: Event, ws: WSContext) {
      socket = ws;
      ping = setInterval(() => (ws.raw as { ping?: () => void } | undefined)?.ping?.(), PING_MS);
    },
    onMessage(e: MessageEvent, ws: WSContext) {
      socket = ws;
      if (e.data instanceof ArrayBuffer) {
        if (!tx) return;
        tx.bytes += e.data.byteLength;
        if (tx.bytes > MAX_UTTERANCE_BYTES) return dropRecording("too long");
        return tx.t.push(new Uint8Array(e.data));
      }
      let msg: ListenClientMessage;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case "start": {
          dropRecording();
          const turn = msg.turn;
          const timer = setTimeout(() => tx?.turn === turn && dropRecording("too long"), MAX_UTTERANCE_MS);
          tx = { turn, t: new Transcription(msg.lang, (text) => send(turn, { type: "partial", text })), bytes: 0, timer };
          break;
        }
        case "cancel":
          if (tx?.turn === msg.turn) dropRecording();
          break;
        case "end":
          if (tx?.turn === msg.turn) {
            if (!validContext(msg.context)) {
              send(msg.turn, { type: "error", message: "Bad request: missing page snapshot or history." });
              send(msg.turn, { type: "done", total_ms: 0 });
              dropRecording();
              break;
            }
            clearTimeout(tx.timer);
            const t = tx.t;
            tx = null;
            void endOfSpeech(msg.turn, t, msg.context);
          }
          break;
        case "abort":
          if (tx?.turn === msg.turn) dropRecording();
          turns.get(msg.turn)?.abort();
          break;
      }
    },
    onClose() {
      clearInterval(ping);
      dropRecording();
      for (const a of turns.values()) a.abort();
      socket = null;
    },
  };
}

const LANGS = new Set(["en", "de", "fr"]);
function validContext(c: unknown): c is TurnContext {
  const x = c as Partial<TurnContext> | null;
  return (
    !!x &&
    typeof x.page_image === "string" &&
    x.page_image.length > 0 &&
    (x.focus_image === null || typeof x.focus_image === "string") &&
    ["pointer", "recent_ink", "none"].includes(x.focus_kind as string) &&
    typeof x.page_number === "number" &&
    LANGS.has(x.lang as string) &&
    validLongTaskFields(x) &&
    typeof x.voice === "string" &&
    (x.lines === undefined || validLines(x.lines)) &&
    Array.isArray(x.history) &&
    x.history.every((h) => h && (h.role === "student" || h.role === "tutor") && typeof h.text === "string") &&
    (x.folder_id === undefined || typeof x.folder_id === "string")
  );
}

export function validLines(lines: unknown): lines is PageLine[] {
  return (
    Array.isArray(lines) &&
    lines.length <= MAX_LINES &&
    lines.every(
      (l) =>
        l &&
        typeof l.id === "string" &&
        ["printed", "written", "tutor"].includes(l.kind) &&
        Array.isArray(l.box) &&
        l.box.length === 4 &&
        l.box.every((n: unknown) => Number.isFinite(n)) &&
        (l.text === undefined || typeof l.text === "string"),
    )
  );
}

export function log(turn: number | string, e: TurnEvent) {
  const p = `[turn ${turn}]`;
  if (e.type === "transcript") console.log(`${p} heard "${e.text}" (${STT_MODEL}, final ${e.ms} ms after end of speech)`);
  if (e.type === "gate") console.log(`${p} for the tutor: ${e.stop ? "STOP" : e.respond ? "YES" : "no"} (${e.source}${e.use ? ` ${e.use.model} ${e.use.ms} ms` : ""})`);
  if (e.type === "ack") console.log(`${p} ack "${e.text}"`);
  if (e.type === "sentence") console.log(`${p} says #${e.seq}: "${e.text}"`);
  if (e.type === "mark") console.log(`${p} points at ${e.line} (${e.style})`);
  if (e.type === "write") console.log(`${p} writes "${e.text}" below ${e.after}`);
  if (e.type === "audio") console.log(`${p} voice #${e.seq} ${e.use.ms} ms`);
  if (e.type === "reply")
    console.log(
      `${p} reply done: ${e.uses.map((u) => `${u.role}=${u.ms}ms${u.tokens ? ` (in ${u.tokens.input}, cache read ${u.tokens.cacheRead} / write ${u.tokens.cacheWrite}, out ${u.tokens.output})` : ""}`).join(" ")}`,
    );
  if (e.type === "error") console.log(`${p} ERROR ${e.message}`);
  if (e.type === "done") console.log(`${p} total ${e.total_ms} ms ${Object.entries(e.marks ?? {}).map(([k, v]) => `${k}@${v}`).join(" ")}`);
}
