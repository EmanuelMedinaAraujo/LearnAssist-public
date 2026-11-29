import type { Annotation, ModelUse, PageLine, TurnEvent, TurnRequest } from "../shared/schema.ts";
import { annotator, mayWrite, pointsAtTerm, writeTools } from "./annotate.ts";
import { SentenceSplitter, isObviousNoise, likelyForTutor, nextAck, stopIntent } from "./fast.ts";
import { renderLongReply } from "./long-replies.ts";
import { modelFor, stream, type Part } from "./models/bedrock.ts";
import { gateDecision } from "./models/gate.ts";
import { LONG_TUTOR_MODEL, lengthCheck, longTutor, type LengthTarget } from "./models/long.ts";
import { pickLines } from "./pointer.ts";
import { synthesize } from "./polly.ts";
import { TUTOR_SYSTEM, tutorUserText, type Material } from "./prompts.ts";
import { budgetMs, searchFolder, type Snippet } from "./rag/search.ts";
import { scopeExercise } from "./worksheet.ts";

type Emit = (e: TurnEvent) => void;

export interface Deps {
  gate: typeof gateDecision;
  stream: typeof stream;
  synthesize: typeof synthesize;
  nextAck: typeof nextAck;
  retrieve?: typeof searchFolder;
  lengthCheck: typeof lengthCheck;
  longTutor: typeof longTutor;
  lengthTimeoutMs?: number;
  point: typeof pickLines;
}
const LIVE: Deps = { gate: gateDecision, stream, synthesize, nextAck, retrieve: searchFolder, lengthCheck, longTutor, point: pickLines };
const LENGTH_TIMEOUT_MS = 1500;
const POINT_TIMEOUT_MS = 4_000;

const preferLength = (length: Promise<Awaited<ReturnType<typeof lengthCheck>> | null>, ready: Promise<void>) =>
  Promise.race([length, ready.then(() => null)]);

export async function runTurn(req: TurnRequest, emitRaw: Emit, o: { signal: AbortSignal; onRespond?: () => boolean | void; onStop?: () => void; t0?: number; marks?: Record<string, number>; deps?: Deps }): Promise<void> {
  const deps = o.deps ?? LIVE;
  const t0 = o.t0 ?? Date.now();
  const marks = o.marks ?? {};
  const mark = (k: string) => (marks[k] ??= Date.now() - t0);
  let closed = false;
  const emit: Emit = (e) => {
    if (closed || (o.signal.aborted && e.type !== "done")) return;
    if (e.type === "done") {
      closed = true;
      e = { ...e, marks };
    }
    emitRaw(e);
  };
  const uses: ModelUse[] = [];
  const tutorAbort = new AbortController();
  const stop = () => tutorAbort.abort();
  o.signal.addEventListener("abort", stop);

  try {
    if (o.signal.aborted) return;
    const captured = req;
    const exercise = scopeExercise(req);
    req = tutorRequest(req, exercise);
    const tutorSpokeLast = req.history.slice(-3).some((h) => h.role === "tutor");
    const forModel = req.typed || (!isObviousNoise(req.utterance, tutorSpokeLast) && !stopIntent(req.utterance));
    let lecture: Retrieval | undefined;
    const sources = () => (lecture ??= retrieve(captured, deps, tutorAbort.signal));
    const start = () => startTutor(req, tutorAbort.signal, deps, sources(), exercise?.number);
    const early = !req.typed && forModel && likelyForTutor(req.utterance) ? start() : null;
    const length = forModel ? checkLength(captured, tutorAbort.signal, deps) : null;
    const earlyVerdict = length && early ? preferLength(length, early.ready) : null;

    const gate = await decide(req, tutorSpokeLast, o.signal, deps);
    if (gate.use) uses.push(gate.use);
    if (o.signal.aborted) return;
    if (gate.stop) {
      o.onStop?.();
      emit({ type: "gate", respond: false, stop: true, source: gate.source, use: gate.use });
      return;
    }
    const superseded = gate.respond && o.onRespond?.() === false;
    emit({ type: "gate", respond: gate.respond && !superseded, source: superseded ? "superseded" : gate.source, use: gate.use });
    if (!gate.respond || superseded) return;

    void sources().then((s) => {
      const shown = s?.hits.filter((h) => h.shown) ?? [];
      if (shown.length) emit({ type: "sources", hits: shown.map(sourceHit), ms: s!.ms });
    });

    let replying = false;
    void deps
      .nextAck(req.lang, req.voice)
      .then((a) => {
        if (!a || replying) return;
        mark("ack");
        emit({ type: "ack", ...a });
      })
      .catch((e) => console.warn(`[ack] ${(e as Error).message}`));

    const standard = early ?? start();
    let tutor: Tutor = standard;
    let longTarget: LengthTarget | undefined;
    let focusBox: PageLine["box"] | undefined;
    if (length) {
      if (req.long_task_focus) {
        void length.then((verdict) => {
          if (verdict?.clearFocus) emit({ type: "long_task_clear_focus" });
        });
      }
      const verdict = await (earlyVerdict ?? preferLength(length, standard.ready));
      if (o.signal.aborted) return;
      if (verdict?.use) {
        uses.push(verdict.use);
        mark("length");
      }
      if (verdict?.long && verdict.target) {
        standard.abort();
        const crop = captured.long_task_crop;
        const selectedRequest: TurnRequest = verdict.target === "focus"
          ? { ...captured, focus_kind: crop?.kind ?? captured.focus_kind, focus_image: crop?.image ?? captured.focus_image }
          : { ...captured, focus_kind: "none", focus_image: null };
        console.log(`[tutor] long handwritten task: ${LONG_TUTOR_MODEL}`);
        try {
          tutor = await prepareLongTutor(selectedRequest, tutorAbort.signal, deps);
          req = selectedRequest;
          longTarget = verdict.target;
          focusBox = verdict.focusBox;
        } catch (e) {
          if (tutorAbort.signal.aborted) throw e;
          console.warn(`[tutor] default tutor instead: ${(e as Error).message}`);
          tutor = start();
        }
      }
    }
    let seq = 0;
    let text = "";
    let audioChain = Promise.resolve();
    const speak = (sentence: string) => {
      const n = seq++;
      if (n === 0) mark("first_sentence");
      replying = true;
      text = text ? `${text} ${sentence}` : sentence;
      emit({ type: "sentence", seq: n, text: sentence });
      const clip = deps.synthesize(sentence, req.lang, req.voice, tutorAbort.signal);
      clip.catch(() => {});
      audioChain = audioChain.then(async () => {
        let r: Awaited<typeof clip>;
        try {
          r = await clip;
        } catch (e) {
          if (!tutorAbort.signal.aborted) console.warn(`[tts] sentence ${n} failed, skipped: ${(e as Error).message}`);
          return;
        }
        const { audio, use } = r;
        if (n === 0) mark("first_audio");
        uses.push(use);
        emit({ type: "audio", seq: n, mime: "audio/mpeg", data: audio, use });
      });
      audioChain.catch(() => {});
    };
    for await (const item of tutor.items) {
      if (typeof item === "string") speak(item);
      else emit(item);
    }
    if (tutor.use.current) uses.push(tutor.use.current);
    const found = req.folder_id ? await sources() : null;
    const lectureNames = found?.hits.map((h) => h.source.replace(/\.pdf$/i, "")) ?? [];
    const worksheetText = lectureNames.reduce((t, name) => t.replace(slideReference(name), "the lecture"), text);
    const pointerExercise = longTarget ? undefined : exercise ?? scopeExercise(req, worksheetText);
    const pageLines = pointerExercise?.lines ?? req.lines ?? [];
    const lines = longTarget === "focus" ? linesInFocusBox(pageLines, focusBox) : pageLines;
    const focus = longTarget === "focus" && captured.long_task_focus
      ? { position: captured.long_task_focus, image: req.focus_image }
      : undefined;
    const term = pointsAtTerm(worksheetText);
    const pointing =
      lines.length && text
        ? deps
            .point({ page_image: req.page_image, lines, history: req.history, utterance: req.utterance, reply: text, exercise: pointerExercise?.number, ...(focus ? { focus } : {}), term, signal: AbortSignal.any([tutorAbort.signal, AbortSignal.timeout(POINT_TIMEOUT_MS)]) })
            .then(({ calls, use }) => {
              uses.push(use);
              const annotate = annotator(lines, false, term);
              for (const call of calls) {
                const a = annotate(call);
                if (a) emit(a);
              }
            })
            .catch((e) => {
              if (!tutorAbort.signal.aborted) console.warn(`[pointer] ${(e as Error).message}`);
            })
        : null;
    await Promise.all([audioChain, pointing]);
    emit({ type: "reply", text, uses });
  } catch (err) {
    if (!o.signal.aborted) {
      console.error("[turn] error", err);
      emit({ type: "error", message: publicError(err) });
    }
  } finally {
    o.signal.removeEventListener("abort", stop);
    tutorAbort.abort();
    emit({ type: "done", total_ms: Date.now() - t0 });
  }
}

const slideReference = (name: string) =>
  new RegExp(`\\b(?:slide|page|folie|seite|diapositive) \\d+ (?:of|from|in|von|aus|de) ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gi");

interface Tutor {
  items: Iterable<string | Annotation> | AsyncIterable<string | Annotation>;
  use: { current?: ModelUse };
}

function linesInFocusBox(lines: PageLine[], box?: PageLine["box"]): PageLine[] {
  if (!box) return [];
  const [left, top, right, bottom] = box;
  return lines.filter(({ box: [x0, y0, x1, y1] }) => {
    const x = (x0 + x1) / 2;
    const y = (y0 + y1) / 2;
    return x >= left && x <= right && y >= top && y <= bottom;
  });
}

function tutorRequest(req: TurnRequest, exercise: ReturnType<typeof scopeExercise>): TurnRequest {
  if (exercise) req = { ...req, lines: exercise.lines };
  if (exercise && (!exercise.lines.length || req.focus_kind === "recent_ink")) {
    return { ...req, focus_kind: "none", focus_image: null };
  }
  return req;
}

function tutorParts(req: TurnRequest, exercise?: number, canWrite = false, course: Snippet[] = [], connected: Material = false, slide?: string): Part[] {
  return [
    { type: "image", data: req.page_image },
    ...(req.focus_image ? [{ type: "image" as const, data: req.focus_image }] : []),
    ...(slide ? [{ type: "image" as const, data: slide }] : []),
    { type: "text", text: tutorUserText({ ...req, canWrite, exercise }, course, connected) },
  ];
}

function checkLength(req: TurnRequest, signal: AbortSignal, deps: Deps) {
  if (req.long_task_tutor !== true || !req.long_task_image) return null;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(deps.lengthTimeoutMs ?? LENGTH_TIMEOUT_MS)]);
  const late = new Promise<null>((resolve) => limit.addEventListener("abort", () => resolve(null), { once: true }));
  const kind = req.long_task_crop?.kind ?? req.focus_kind;
  const answer = deps.lengthCheck(req.history, req.utterance, req.long_task_image, limit, kind, req.long_task_focus).catch((e) => {
    if (!signal.aborted) console.warn(`[length] default tutor: ${(e as Error).message}`);
    return null;
  });
  return Promise.race([answer, late]);
}

async function prepareLongTutor(req: TurnRequest, signal: AbortSignal, deps: Deps): Promise<Tutor> {
  const r = await deps.longTutor(tutorParts(req), signal);
  signal.throwIfAborted();
  const spoken = renderLongReply(r.selection, req.lang);
  if (!spoken) throw new Error("long-task tutor did not select a supported reply");
  return { items: [spoken], use: { current: r.use } };
}

type Retrieval = ReturnType<typeof retrieve>;

function startTutor(req: TurnRequest, signal: AbortSignal, deps: Deps, sources: Retrieval, exercise?: number) {
  const use: { current?: ModelUse } = {};
  const own = new AbortController();
  const either = AbortSignal.any([signal, own.signal]);
  const canWrite = mayWrite(req.history, req.utterance);
  let markReady = () => {};
  const ready = new Promise<void>((r) => (markReady = r));
  const lines = req.lines ?? [];
  const annotate = annotator(lines, canWrite);
  const queue: (string | Annotation)[] = [];
  let finished = false;
  let failure: unknown = null;
  let wake: (() => void) | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  void (async () => {
    const split = new SentenceSplitter();
    try {
      let course: Snippet[] = [];
      let material: Material = false;
      if (req.folder_id) {
        const found = await sources;
        either.throwIfAborted();
        course = found?.hits ?? [];
        material = found ? true : "unavailable";
      }
      const figure = course.find((c) => c.image);
      const parts = tutorParts(req, exercise, canWrite, course, material, figure?.image ?? undefined);
      const tools = writeTools(lines, canWrite);
      for await (const delta of deps.stream("tutor", { system: TUTOR_SYSTEM, parts, maxTokens: 2000, signal: either, use, ...(tools.length ? { tools, effort: "medium" } : {}) })) {
        const sentences = typeof delta === "string" ? split.push(delta) : split.flush();
        queue.push(...sentences);
        if (sentences.length) markReady();
        if (typeof delta !== "string") {
          const a = annotate(delta);
          if (a) queue.push(a);
        }
        notify();
      }
      queue.push(...split.flush());
      markReady();
    } catch (e) {
      failure = e;
    } finally {
      finished = true;
      notify();
    }
  })();

  async function* items(): AsyncGenerator<string | Annotation> {
    for (;;) {
      if (queue.length) yield queue.shift()!;
      else if (failure) throw failure;
      else if (finished) return;
      else await new Promise<void>((r) => (wake = r));
    }
  }
  return { items: items(), use, ready, abort: () => own.abort() };
}

const minScore = () => Number(process.env.RAG_MIN_SCORE ?? 0.15);
const showScore = () => Number(process.env.RAG_SHOW_SCORE ?? 0.5);

const ASKS_FOR_MATERIAL = /\b(folien?|slides?|skript\w*|script\w*|vorlesung\w*|lecture\w*|unterlagen|material\w*|nachlesen|read up)\b/i;
export const asksForMaterial = (utterance: string) => ASKS_FOR_MATERIAL.test(utterance);

export function pickPassages(hits: Snippet[], asked = false): Snippet[] {
  if (!hits.length || !hits[0].reranked) return hits;
  const relevant = hits.filter((h) => h.score >= minScore());
  const bar = asked ? minScore() : showScore();
  return relevant.map((h, i) => (i === 0 && h.score >= bar ? { ...h, shown: true } : h));
}

const sourceHit = (h: Snippet) => ({
  doc_id: h.doc_id,
  source: h.source,
  page: h.page,
  title: h.title,
  excerpt: h.text.replace(/\s+/g, " ").trim().slice(0, 280),
});

async function retrieve(req: TurnRequest, deps: Deps, signal: AbortSignal): Promise<{ hits: Snippet[]; ms: number } | null> {
  if (!req.folder_id || !deps.retrieve) return null;
  const t0 = Date.now();
  const said = req.utterance.trim();
  const query = said.split(/\s+/).length < 4 ? [said, ...req.history.slice(-2).map((h) => h.text)].join(" ") : said;
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, budgetMs());
  const aborted = new Promise<never>((_, reject) => ctrl.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  aborted.catch(() => {});
  try {
    const { hits } = await Promise.race([deps.retrieve(req.folder_id, query.slice(0, 600), 3, ctrl.signal), aborted]);
    const picked = pickPassages(hits, asksForMaterial(said));
    const shown = picked.find((h) => h.shown);
    console.log(
      `[rag] "${said.slice(0, 60)}": top ${hits[0] ? `${hits[0].source}#${hits[0].page} ${hits[0].score}` : "none"} → ${picked.length} in the prompt${shown ? `, showing ${shown.source}#${shown.page}` : ""} (${Date.now() - t0} ms)`,
    );
    return { hits: picked, ms: Date.now() - t0 };
  } catch (e) {
    if (!signal.aborted)
      console.warn(ctrl.signal.aborted ? `[rag] retrieval took longer than ${budgetMs()} ms, answering without lecture material` : `[rag] retrieval failed, answering without lecture material: ${(e as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

async function decide(
  req: TurnRequest,
  tutorSpokeLast: boolean,
  signal: AbortSignal,
  deps: Deps,
): Promise<{ respond: boolean; stop?: boolean; source: "model" | "heuristic" | "typed"; use?: ModelUse }> {
  if (req.typed) return { respond: true, source: "typed" };
  if (stopIntent(req.utterance)) return { respond: false, stop: true, source: "heuristic" };
  if (isObviousNoise(req.utterance, tutorSpokeLast)) return { respond: false, source: "heuristic" };
  const r = await deps.gate(req.history, req.utterance, AbortSignal.any([signal, AbortSignal.timeout(8_000)]));
  return { respond: r.word === "YES", stop: r.word === "STOP", source: "model", use: r.use };
}

export const models = () => ({ gate: modelFor("gate"), tutor: modelFor("tutor") });

export function publicError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  const msg = `${e?.name && e.name !== "Error" ? `${e.name}: ` : ""}${e?.message ?? String(err)}`;
  return msg.replace(/arn:aws:\S+/g, "<arn>").replace(/\b\d{12}\b/g, "<account>").slice(0, 300);
}
