import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { HistoryEntry, PageLine, TurnEvent, TurnRequest } from "../shared/schema.ts";
import type { LengthTarget } from "../server/models/long.ts";
import { runTurn, type Deps } from "../server/pipeline.ts";
import { SentenceSplitter } from "../server/fast.ts";
import { gateUserText, renderHistory } from "../server/prompts.ts";
import { heard, historyToSend, insertAfter, newTurn } from "../src/tutor/session.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakes(o: { gate?: string; gateMs?: number; tutorText?: string; tutorDelayMs?: number; ttsMs?: (text: string) => number; ack?: boolean; long?: boolean | "fail" | "never"; lengthMs?: number; sonnet?: string | "fail"; clearFocus?: boolean; target?: LengthTarget; focusBox?: PageLine["box"] } = {}) {
  const calls: { kind: string; at: number; text?: string; aborted?: () => boolean }[] = [];
  const t0 = Date.now();
  const deps: Deps = {
    gate: (async (history: HistoryEntry[], utterance: string) => {
      calls.push({ kind: "gate", at: Date.now() - t0, text: gateUserText(history, utterance) });
      await sleep(o.gateMs ?? 20);
      return { word: (o.gate ?? "YES") as "YES" | "NO" | "STOP", use: { role: "gate", model: "fake-gate", ms: o.gateMs ?? 20 } };
    }) as Deps["gate"],
    stream: async function* (_role: string, x: { signal: AbortSignal; use: { current?: unknown } }) {
      const c = { kind: "tutor", at: Date.now() - t0, aborted: () => x.signal.aborted };
      calls.push(c);
      await sleep(o.tutorDelayMs ?? 10);
      for (const w of (o.tutorText ?? "Nice start on line one. Take another look at your steps. Which one are you least sure about?").split(/(?<= )/)) {
        if (x.signal.aborted) throw new Error("aborted");
        yield w;
        await sleep(1);
      }
      x.use.current = { role: "tutor", model: "fake-tutor", ms: 5 };
    } as Deps["stream"],
    synthesize: (async (text: string) => {
      calls.push({ kind: "tts", at: Date.now() - t0, text });
      await sleep(o.ttsMs?.(text) ?? 5);
      return { audio: Buffer.from(text).toString("base64"), use: { role: "tts", model: "fake-polly", ms: 5 } };
    }) as Deps["synthesize"],
    nextAck: (async () => (o.ack === false ? null : { text: "Let me take a look.", mime: "audio/mpeg", data: "QUNL" })) as Deps["nextAck"],
    lengthCheck: async (_history, _utterance, _image, _signal, focus, position) => {
      calls.push({ kind: "length", at: Date.now() - t0, text: JSON.stringify({ focus, position }) });
      if (o.long === "never") return new Promise<never>(() => {});
      await sleep(o.lengthMs ?? 5);
      if (o.long === "fail") throw new Error("length check down");
      return { long: o.long ?? false, clearFocus: o.clearFocus ?? false, target: o.target ?? "single", focusBox: o.focusBox, use: { role: "length", model: "fake-length", ms: 5 } };
    },
    longTutor: (async () => {
      calls.push({ kind: "long", at: Date.now() - t0 });
      if (o.sonnet === "fail") throw new Error("openrouter down");
      return { selection: o.sonnet ?? "last_step", use: { role: "tutor", model: "fake-sonnet", ms: 5 } };
    }) as Deps["longTutor"],
    point: (async () => ({ calls: [], use: { role: "pointer", model: "fake", ms: 1 } })) as Deps["point"],
  };
  return { deps, calls };
}

const req = (utterance: string, history: HistoryEntry[] = [], typed = false): TurnRequest => ({
  utterance,
  typed,
  lang: "en",
  voice: "Ruth:generative",
  history,
  page_image: "UEFHRQ==",
  focus_image: null,
  focus_kind: "none",
  page_number: 1,
});

async function run(r: TurnRequest, deps: Deps, signal = new AbortController().signal) {
  const events: TurnEvent[] = [];
  await runTurn(r, (e) => events.push(e), { signal, deps });
  return events;
}

describe("turn", () => {
  test("a question: decision → ack → sentences → audio in order → reply → done", async () => {
    const { deps, calls } = fakes({ gate: "YES" });
    const ev = await run(req("so what do I do with the minus here"), deps);
    const types = ev.map((e) => e.type);
    assert.equal(types[0], "gate");
    assert.ok(types.includes("ack"));
    assert.ok(types.indexOf("ack") < types.indexOf("audio"), "the acknowledgement plays before the reply");
    const sentences = ev.filter((e) => e.type === "sentence");
    assert.deepEqual(
      sentences.map((s) => s.text),
      ["Nice start on line one.", "Take another look at your steps.", "Which one are you least sure about?"],
    );
    assert.deepEqual(ev.filter((e) => e.type === "audio").map((e) => e.seq), [0, 1, 2]);
    const reply = ev.find((e) => e.type === "reply");
    assert.equal(reply?.text, sentences.map((s) => s.text).join(" "));
    assert.equal(types.at(-1), "done");
    assert.equal(calls.filter((c) => c.kind === "gate").length, 1);
  });

  test("the decision model says no: no tutor output, the speculative call is aborted", async () => {
    const { deps, calls } = fakes({ gate: "NO", gateMs: 40, tutorDelayMs: 100 });
    const ev = await run(req("what was the next one again"), deps);
    assert.deepEqual(
      ev.map((e) => e.type),
      ["gate", "done"],
    );
    const tutor = calls.find((c) => c.kind === "tutor");
    assert.ok(tutor, "the tutor started in parallel with the decision model");
    assert.ok(tutor.aborted?.(), "and was aborted");
  });

  test("the decision model gets the conversation; filler and clear requests skip it", async () => {
    const { deps, calls } = fakes();
    await run(req("ok thanks", [{ role: "student", text: "why is this wrong" }, { role: "tutor", text: "Look at line two again." }]), deps);
    assert.match(calls[0].text ?? "", /Student: why is this wrong\nTutor: Look at line two again\./);
    assert.match(calls[0].text ?? "", /The student just said ===\n"ok thanks"/);

    const a = fakes();
    const noise = await run(req("um"), a.deps);
    assert.deepEqual(noise.map((e) => e.type), ["gate", "done"]);
    assert.equal(a.calls.length, 0, "no model call for filler");

    const b = fakes();
    await run(req("I'm stuck, can you help me"), b.deps);
    assert.equal(b.calls.filter((c) => c.kind === "gate").length, 1, "even a clear request goes to the decision model (it may come with a stop)");
    assert.ok(b.calls.some((c) => c.kind === "tutor"), "and the tutor starts in parallel");

    const { stopIntent } = await import("../server/fast.ts");
    for (const u of ["Don't talk. I'm stuck", "Stopp, ich komme nicht weiter", "Ça suffit, je ne comprends pas", "Be quiet please", "stop", "Halt. I'm stuck.", "Halt. Ich komme nicht weiter.", "Never mind. I'm stuck.", "Okay, never mind", "Forget it, I don't get it", "Laisse tomber, je suis perdu"]) assert.ok(stopIntent(u), `${u} is a stop`);
    for (const u of ["why is this wrong", "is it stopped?", "the stop sign problem, can you help", "mom stop it", "Stop signs have eight sides, right?", "Ruhe ist wichtig beim Lernen, oder?", "Silence veut dire quoi ici ?"]) assert.ok(!stopIntent(u), `${u} is not a stop by itself`);
    const c2 = fakes({ gate: "STOP" });
    for (const u of ["Please be silent, I'm stuck", "Sei mal still, ich komme nicht weiter", "Ça suffit, aide-moi"]) {
      const ev = await run(req(u), c2.deps);
      assert.ok(ev[0].type === "gate" && ev[0].stop, `${u}: a stop`);
    }
    assert.equal(c2.calls.filter((c) => c.kind === "tutor").length, 0, "stop + help sentences start no tutor call");
  });

  test("typed questions skip the decision model", async () => {
    const { deps, calls } = fakes();
    const ev = await run(req("explain step two", [], true), deps);
    assert.equal(ev[0].type === "gate" && ev[0].source, "typed");
    assert.equal(calls.filter((c) => c.kind === "gate").length, 0);
  });

  test("audio is sent in sentence order even when a later clip is synthesized first", async () => {
    const { deps } = fakes({ ttsMs: (t) => (t.startsWith("Nice") ? 60 : 5) });
    const ev = await run(req("is this right"), deps);
    assert.deepEqual(ev.filter((e) => e.type === "audio").map((e) => e.seq), [0, 1, 2]);
  });

  test("no acknowledgement after the reply has started", async () => {
    const { deps } = fakes({ tutorDelayMs: 0 });
    deps.nextAck = (async () => {
      await sleep(80);
      return { text: "late", mime: "audio/mpeg", data: "" };
    }) as Deps["nextAck"];
    const ev = await run(req("is this right"), deps);
    assert.ok(!ev.some((e) => e.type === "ack"));
  });

  test("an aborted turn stops sending (barge-in / newer question)", async () => {
    const { deps } = fakes({ tutorDelayMs: 30 });
    const ac = new AbortController();
    const events: TurnEvent[] = [];
    const p = runTurn(req("is this right"), (e) => events.push(e), { signal: ac.signal, deps });
    await sleep(15);
    ac.abort();
    await p.catch(() => {});
    assert.ok(!events.some((e) => e.type === "sentence" || e.type === "audio"));
    assert.equal(events.at(-1)?.type, "done");
  });

  test("abort while Polly is still synthesizing: no unhandled rejection, one done", async () => {
    const { deps } = fakes({ tutorDelayMs: 0 });
    deps.synthesize = ((_t: string, _l: string, _v: string, signal?: AbortSignal) =>
      new Promise((_res, rej) => signal?.addEventListener("abort", () => rej(Object.assign(new Error("AbortError"), { name: "AbortError" }))))) as Deps["synthesize"];
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    const ac = new AbortController();
    const events: TurnEvent[] = [];
    const p = runTurn(req("is this right"), (e) => events.push(e), { signal: ac.signal, deps });
    await sleep(30);
    ac.abort();
    await p;
    await sleep(20);
    process.off("unhandledRejection", onUnhandled);
    assert.deepEqual(unhandled, []);
    assert.equal(events.filter((e) => e.type === "done").length, 1);
    assert.ok(!events.some((e) => e.type === "error"), "an abort is not an error");
  });

  test("a failing model: one error event, then exactly one done, and runTurn does not throw", async () => {
    const { deps } = fakes();
    deps.gate = (async () => {
      throw Object.assign(new Error("User: arn:aws:iam::123456789012:user/x is not authorized"), { name: "AccessDeniedException" });
    }) as Deps["gate"];
    const ev = await run(req("what about the next step"), deps);
    assert.deepEqual(ev.filter((e) => e.type !== "gate").map((e) => e.type), ["error", "done"]);
    const err = ev.find((e) => e.type === "error");
    assert.ok(err && !/123456789012|arn:aws/.test(err.message), "no account id or ARN goes to the iPad");
  });

  test("a superseded yes is sent as a no, and nothing else follows; an ack failure is harmless", async () => {
    const { deps } = fakes({ gate: "YES" });
    deps.nextAck = (async () => {
      throw new Error("polly down");
    }) as Deps["nextAck"];
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    const sup: TurnEvent[] = [];
    await runTurn(req("why does this happen with the sign"), (e) => sup.push(e), { signal: new AbortController().signal, deps, onRespond: () => false });
    assert.deepEqual(sup.map((e) => e.type), ["gate", "done"]);
    assert.ok(sup[0].type === "gate" && !sup[0].respond && sup[0].source === "superseded");
    const ok: TurnEvent[] = [];
    await runTurn(req("why does this happen with the sign"), (e) => ok.push(e), { signal: new AbortController().signal, deps });
    await sleep(10);
    process.off("unhandledRejection", onUnhandled);
    assert.deepEqual(unhandled, [], "a failing acknowledgement does not crash the server");
    assert.ok(ok.some((e) => e.type === "audio") && !ok.some((e) => e.type === "ack"));
  });

  test("one sentence that fails to synthesize does not silence the ones after it", async () => {
    const { deps } = fakes();
    const synth = deps.synthesize;
    deps.synthesize = ((text: string, ...rest: unknown[]) => (text.startsWith("Take") ? Promise.reject(new Error("polly hiccup")) : (synth as any)(text, ...rest))) as Deps["synthesize"];
    const ev = await run(req("is this right"), deps);
    assert.deepEqual(ev.filter((e) => e.type === "audio").map((e) => e.seq), [0, 2]);
    assert.ok(ev.some((e) => e.type === "reply"));
  });

  test("stop: the student tells the tutor to stop → onStop, no reply, no tutor call (also when the model says STOP)", async () => {
    let stops = 0;
    const a = fakes();
    const ev = await (async () => {
      const out: TurnEvent[] = [];
      await runTurn(req("stop"), (e) => out.push(e), { signal: new AbortController().signal, deps: a.deps, onStop: () => stops++ });
      return out;
    })();
    assert.deepEqual(ev.map((e) => e.type), ["gate", "done"]);
    assert.ok(ev[0].type === "gate" && ev[0].stop && !ev[0].respond);
    assert.equal(a.calls.length, 0, "the regex catches a bare 'stop': no model call");
    const b = fakes({ gate: "STOP" });
    const out: TurnEvent[] = [];
    await runTurn(req("okay I think I've got it now actually"), (e) => out.push(e), { signal: new AbortController().signal, deps: b.deps, onStop: () => stops++ });
    assert.ok(out[0].type === "gate" && out[0].stop && out[0].source === "model");
    assert.equal(stops, 2);
    assert.ok(!out.some((e) => e.type === "sentence"));
  });

  test("a STOP word in a help sentence goes to the model instead of the YES shortcut", async () => {
    const { deps, calls } = fakes({ gate: "STOP" });
    const out: TurnEvent[] = [];
    let stops = 0;
    await runTurn(req("I'm stuck but let me do it myself"), (e) => out.push(e), { signal: new AbortController().signal, deps, onStop: () => stops++ });
    assert.equal(calls.filter((c) => c.kind === "gate").length, 1, "the model decided");
    assert.equal(calls.filter((c) => c.kind === "tutor").length, 0, "no speculative tutor call");
    assert.ok(out[0].type === "gate" && out[0].stop);
    assert.equal(stops, 1);
  });

  test("onRespond fires on yes only", async () => {
    let n = 0;
    const yes = fakes({ gate: "YES" });
    await runTurn(req("why does this happen with the sign"), () => {}, { signal: new AbortController().signal, deps: yes.deps, onRespond: () => { n++; } });
    const no = fakes({ gate: "NO" });
    await runTurn(req("why does this happen with the sign"), () => {}, { signal: new AbortController().signal, deps: no.deps, onRespond: () => { n++; } });
    assert.equal(n, 1);
  });
});

const longReq = (utterance: string, typed = false): TurnRequest => ({ ...req(utterance, [], typed), long_task_tutor: true, long_task_image: "UEFHRQ==" });
const spoken = (ev: TurnEvent[]) => ev.filter((e) => e.type === "sentence").map((e) => e.text);
const tutorModel = (ev: TurnEvent[]) => ev.find((e) => e.type === "reply")?.uses.find((u) => u.role === "tutor")?.model;
const worksheetLines: NonNullable<TurnRequest["lines"]> = [
  { id: "P1", kind: "printed", text: "1. Solve the equation.", box: [45, 35, 500, 70] },
  { id: "W1", kind: "written", box: [45, 80, 150, 120] },
  { id: "P2", kind: "printed", text: "2. Discuss the curve.", box: [45, 300, 500, 335] },
  { id: "W2", kind: "written", box: [45, 620, 450, 660] },
];

describe("long-task tutor setting", () => {
  test("off: no length check and no long-task tutor, even with an image attached", async () => {
    const { deps, calls } = fakes({ long: true });
    await run(req("is this right"), deps);
    await run({ ...req("is this right"), long_task_tutor: false, long_task_image: "UEFHRQ==" }, deps);
    assert.ok(!calls.some((c) => c.kind === "length" || c.kind === "long"));
  });

  test("a long task: the speculative tutor is aborted and the app renders Sonnet's selected reply", async () => {
    const { deps, calls } = fakes({ long: true, tutorDelayMs: 80 });
    const position = { x: 20, y: 30 };
    const ev = await run({ ...longReq("so what do I do with the minus here"), focus_kind: "pointer", long_task_focus: position }, deps);
    assert.deepEqual(spoken(ev), ["What changes between your last two lines?"]);
    assert.equal(tutorModel(ev), "fake-sonnet");
    assert.equal(calls.filter((c) => c.kind === "tutor").length, 1);
    assert.ok(calls.find((c) => c.kind === "tutor")?.aborted?.(), "the speculative call is aborted");
    assert.deepEqual(JSON.parse(calls.find((c) => c.kind === "length")?.text ?? "{}"), { focus: "pointer", position });
    assert.equal(calls.find((c) => c.kind === "tts")?.text, "What changes between your last two lines?");
    assert.ok(ev.some((e) => e.type === "reply" && e.uses.some((u) => u.role === "length")));
  });

  test("typed questions get the length check too", async () => {
    const { deps, calls } = fakes({ long: true, tutorDelayMs: 80 });
    const ev = await run(longReq("explain step two", true), deps);
    assert.equal(calls.filter((c) => c.kind === "gate").length, 0);
    assert.equal(calls.filter((c) => c.kind === "length").length, 1);
    assert.equal(tutorModel(ev), "fake-sonnet");
  });

  test("Sonnet and the annotation picker use the full request for a text-identified task", async () => {
    for (const utterance of [
      "Can you check the curve discussion, not exercise one?",
      "Can you skip exercise one and check the curve discussion?",
      "Can you check exercise two, not exercise one?",
    ]) {
      const { deps, calls } = fakes({ long: true, tutorDelayMs: 80, sonnet: "line_4", target: "explicit" });
      const position = { x: 13, y: 15 };
      const ev = await run({
        ...longReq(utterance, true),
        focus_kind: "pointer",
        focus_image: "Rk9DVVM=",
        long_task_focus: position,
        lines: worksheetLines,
      }, {
        ...deps,
        longTutor: (parts, signal) => {
          const prompt = parts.find((p) => p.type === "text")?.text ?? "";
          assert.equal(parts.filter((p) => p.type === "image").length, 1);
          assert.ok(prompt.includes(utterance));
          assert.doesNotMatch(prompt, /asking about printed exercise/);
          return deps.longTutor(parts, signal);
        },
        point: async ({ exercise, lines, focus, reply }) => {
          assert.equal(exercise, undefined);
          assert.equal(focus, undefined);
          assert.deepEqual(lines, worksheetLines);
          assert.equal(reply, "What changes in the step that leads to line 4?");
          return { calls: [{ tool: "point_at_line", input: { line: "W2" } }], use: { role: "pointer", model: "fake", ms: 1 } };
        },
      });
      assert.equal(tutorModel(ev), "fake-sonnet");
      assert.deepEqual(JSON.parse(calls.find((c) => c.kind === "length")?.text ?? "{}"), { focus: "pointer", position });
      assert.equal(calls.find((c) => c.kind === "tts")?.text, "What changes in the step that leads to line 4?");
      assert.deepEqual(ev.find((e) => e.type === "mark"), { type: "mark", line: "W2", style: "circle" });
    }
  });

  test("switching the active mark switches the picker focus and rejects circles outside Jev's region", async () => {
    const marks: [number, number, string, PageLine["box"]][] = [
      [1, 10, "T05F", [40, 30, 520, 250]],
      [2, 65, "VFdP", [40, 290, 520, 680]],
    ];
    for (const [exercise, y, image, focusBox] of marks) {
      const { deps } = fakes({ long: true, tutorDelayMs: 80, target: "focus", focusBox });
      const position = { x: 13, y };
      const events = await run({
        ...longReq("Can you check this one?", true),
        focus_kind: "pointer",
        focus_image: "T0xE",
        long_task_focus: position,
        long_task_crop: { kind: "recent_ink", image },
        lines: worksheetLines,
      }, {
        ...deps,
        longTutor: (parts, signal) => {
          assert.deepEqual(parts.filter((p) => p.type === "image").map((p) => p.data), ["UEFHRQ==", image]);
          assert.doesNotMatch(parts.find((p) => p.type === "text")?.text ?? "", /asking about printed exercise/);
          assert.match(parts.find((p) => p.type === "text")?.text ?? "", /wrote most recently/);
          return deps.longTutor(parts, signal);
        },
        point: async ({ exercise: chosen, lines, focus, reply }) => {
          assert.equal(chosen, undefined);
          assert.deepEqual(focus, { position, image });
          assert.deepEqual(lines.map((line) => line.id), [`P${exercise}`, `W${exercise}`]);
          assert.equal(reply, "What changes between your last two lines?");
          return {
            calls: ["W1", "W2"].map((line) => ({ tool: "point_at_line", input: { line } })),
            use: { role: "pointer", model: "fake", ms: 1 },
          };
        },
      });
      assert.equal(tutorModel(events), "fake-sonnet");
      assert.deepEqual(events.filter((e) => e.type === "mark"), [{ type: "mark", line: `W${exercise}`, style: "circle" }]);
    }
  });

  test("a right-column focus keeps its lines across other exercise headings", async () => {
    const rightLines: PageLine[] = [
      { id: "P3", kind: "printed", text: "Curve discussion", box: [590, 150, 900, 170] },
      ...Array.from({ length: 16 }, (_, i): PageLine => ({
        id: `R${i + 1}`, kind: "written", box: [590, 190 + i * 35, 950, 205 + i * 35],
      })),
    ];
    const position = { x: 75, y: 25 };
    const image = "Rk9DVVM=";
    const turn: TurnRequest = {
      ...longReq("Can you check this one?", true),
      focus_kind: "pointer",
      focus_image: image,
      long_task_focus: position,
      lines: [...worksheetLines, ...rightLines],
    };
    const { deps } = fakes({ long: true, tutorDelayMs: 80, target: "focus", focusBox: [580, 140, 960, 750] });
    const events = await run(turn, {
      ...deps,
      longTutor: (parts, signal) => {
        assert.doesNotMatch(parts.find((p) => p.type === "text")?.text ?? "", /asking about printed exercise/);
        return deps.longTutor(parts, signal);
      },
      point: async ({ exercise, lines, focus }) => {
        assert.equal(exercise, undefined);
        assert.deepEqual(lines, rightLines);
        assert.deepEqual(focus, { position, image });
        return { calls: [{ tool: "point_at_line", input: { line: "R16" } }], use: { role: "pointer", model: "fake", ms: 1 } };
      },
    });
    assert.equal(tutorModel(events), "fake-sonnet");
    assert.deepEqual(events.filter((e) => e.type === "mark"), [{ type: "mark", line: "R16", style: "circle" }]);

    const unlocated = fakes({ long: true, tutorDelayMs: 80, target: "focus" });
    const withoutBox = await run(turn, unlocated.deps);
    assert.equal(tutorModel(withoutBox), "fake-sonnet");
    assert.ok(!withoutBox.some((e) => e.type === "mark" || (e.type === "reply" && e.uses.some((u) => u.role === "pointer"))));
  });

  test("not a long task, or a failing check: the default tutor answers", async () => {
    for (const long of [false, "fail"] as const) {
      const { deps, calls } = fakes({ long, tutorDelayMs: 40 });
      const ev = await run(longReq("is this right"), deps);
      assert.equal(tutorModel(ev), "fake-tutor");
      assert.ok(!calls.some((c) => c.kind === "long"));
    }
  });

  test("Haiku uses the same images, worksheet scope and annotations with either setting", async () => {
    for (const { utterance, options, expectedExercise } of [
      { utterance: "Is this right?", options: { long: false }, expectedExercise: undefined },
      { utterance: "Is this right?", options: { long: "fail" }, expectedExercise: undefined },
      { utterance: "Can you check exercise two?", options: { long: true, target: "explicit", sonnet: "fallback" }, expectedExercise: 2 },
      { utterance: "Is this right?", options: { long: true, target: "focus", sonnet: "fail" }, expectedExercise: undefined },
    ] as const) {
      const turn: TurnRequest = {
        ...longReq(utterance, true),
        focus_kind: "pointer",
        focus_image: "T0xE",
        long_task_focus: { x: 13, y: 65 },
        long_task_crop: { kind: "recent_ink", image: "TkVX" },
        lines: worksheetLines,
      };
      const execute = async (enabled: boolean) => {
        const { deps, calls } = fakes({ ...options, tutorDelayMs: 80 });
        const streams: Parameters<Deps["stream"]>[1]["parts"][] = [];
        const pointInput: Omit<Parameters<Deps["point"]>[0], "signal">[] = [];
        const events = await run({ ...turn, long_task_tutor: enabled }, {
          ...deps,
          stream: (role, args) => {
            streams.push(args.parts);
            return deps.stream(role, args);
          },
          point: async ({ signal: _signal, ...args }) => {
            pointInput.push(args);
            return { calls: [{ tool: "point_at_line", input: { line: "W2" } }], use: { role: "pointer", model: "fake", ms: 1 } };
          },
        });
        return { events, streams, pointInput, calls };
      };
      const off = await execute(false);
      const on = await execute(true);
      assert.equal(tutorModel(on.events), "fake-tutor");
      assert.deepEqual(on.streams.at(-1), off.streams[0]);
      assert.deepEqual(on.streams.at(-1)?.filter((p) => p.type === "image").map((p) => p.data), ["UEFHRQ==", "T0xE"]);
      assert.deepEqual(on.pointInput, off.pointInput);
      assert.equal(on.pointInput[0]?.exercise, expectedExercise);
      assert.deepEqual(on.events.filter((e) => e.type === "mark"), [{ type: "mark", line: "W2", style: "circle" }]);
      assert.deepEqual(JSON.parse(on.calls.find((c) => c.kind === "length")?.text ?? "{}"), { focus: "recent_ink", position: { x: 13, y: 65 } });
      assert.equal(on.calls.filter((c) => c.kind === "long").length, options.long === true ? 1 : 0);
    }
  });

  test("a check that never answers does not hold up the default tutor", async () => {
    const { deps, calls } = fakes({ long: "never" });
    const started = Date.now();
    const ev = await run(longReq("is this right"), { ...deps, lengthTimeoutMs: 10_000 });
    assert.ok(Date.now() - started < 1000, "the reply did not wait for the check");
    assert.equal(tutorModel(ev), "fake-tutor");
    assert.ok(!calls.some((c) => c.kind === "long"));
  });

  test("the length check uses the verdict for the identified task only", async (t) => {
    const { lengthCheck } = await import("../server/models/long.ts");
    const long = { choice: "long", probabilities: { long: 0.99 } };
    const short = { choice: "other", probabilities: { long: 0.01 } };
    let answers: Record<string, { choice: string; probabilities?: Record<string, number> }> = {};
    let hasFocus = true;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      assert.deepEqual(Object.keys(body.questions), hasFocus ? ["length", "target", "focused_length", "focused_box"] : ["length", "target"]);
      assert.match(body.state[0], hasFocus ? /12% from the left and 15% from the top/ : /No active worksheet focus/);
      return Response.json({ answers });
    });
    for (const [target, score, named, focused, expected] of [
      ["focus", 0.99, short, long, true],
      ["explicit", 0.95, short, long, false],
      ["context", 0.99, long, long, false],
      ["explicit", 0.47, long, long, false],
      ["focus", 0.59, long, long, false],
      ["ambiguous", 0.99, long, long, false],
      ["outside_focus", 0.99, long, long, false],
      ["focus", 0.99, long, { choice: "long", probabilities: { long: 0.79 } }, false],
    ] as const) {
      answers = { target: { choice: target, probabilities: { [target]: score } }, length: named, focused_length: focused };
      const result = await lengthCheck([], "Is this right?", "UEFHRQ==", AbortSignal.timeout(1000), "pointer", { x: 12, y: 15 });
      assert.equal(result.long, expected);
      assert.equal(result.clearFocus, target === "explicit" || target === "outside_focus" || target === "context");
    }
    hasFocus = false;
    for (const [choice, expected] of [["single", true], ["focus", false], ["other", false]] as const) {
      answers = { target: { choice, probabilities: { [choice]: 1 } }, length: long, focused_length: long };
      const result = await lengthCheck([], "Is this right?", "UEFHRQ==", AbortSignal.timeout(1000), "none");
      assert.equal(result.long, expected);
    }
  });

  test("multi-exercise and unmarked-exercise requests skip the length call and clear saved focus", async (t) => {
    const { lengthCheck } = await import("../server/models/long.ts");
    const network = t.mock.method(globalThis, "fetch", async () => Response.json({
      answers: { target: { choice: "explicit", probabilities: { explicit: 1 } }, length: { choice: "long", probabilities: { long: 1 } } },
    }));
    const { deps, calls } = fakes({ tutorDelayMs: 40 });
    const focused = { focus_kind: "pointer", long_task_focus: { x: 20, y: 80 } } as const;
    for (const utterance of [
      "Are both of these right?",
      "Are they both right?",
      "Is everything on this page correct?",
      "How about the other one?",
      "What about the one I wasn't pointing at?",
      "Stimmen beide Aufgaben?",
      "Est-ce que les deux exercices sont corrects ?",
    ]) {
      const ev = await run({ ...longReq(utterance, true), ...focused }, { ...deps, lengthCheck });
      assert.equal(tutorModel(ev), "fake-tutor");
      assert.ok(ev.some((e) => e.type === "long_task_clear_focus"));
      assert.ok(!ev.some((e) => e.type === "reply" && e.uses.some((u) => u.role === "length")));
    }
    assert.equal(network.mock.callCount(), 0);
    assert.ok(!calls.some((c) => c.kind === "long"));
    for (const utterance of [
      "What do I do to both sides here?",
      "What about the other one, exercise two?",
      "What about the other problem, the curve discussion?",
      "For the volume problem, are both of these right, my derivative and my maximum?",
    ]) {
      const ev = await run({ ...longReq(utterance, true), ...focused }, { ...deps, lengthCheck });
      assert.equal(tutorModel(ev), "fake-sonnet");
    }
    assert.equal(network.mock.callCount(), 4);
  });

  test("Jev's focus box is optional and must contain the mark at sufficient confidence", async (t) => {
    const { lengthCheck } = await import("../server/models/long.ts");
    let region: { type: string; confidence: number; box: object } | undefined;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      assert.equal(JSON.parse(String(init.body)).questions.focused_box.type, "box");
      return Response.json({
        answers: {
          target: { choice: "focus", probabilities: { focus: 1 } },
          focused_length: { choice: "long", probabilities: { long: 1 } },
          focused_box: region,
        },
      });
    });
    const right = { left: 0.58, top: 0.14, right: 0.96, bottom: 0.75 };
    for (const [box, confidence, expected] of [
      [right, 0.9, [580, 140, 960, 750]],
      [right, 0.49, [580, 140, 960, 750]],
      [right, 0.44, undefined],
      [{ ...right, right: 0.7 }, 0.9, undefined],
      [{ ...right, bottom: 0.1 }, 0.9, undefined],
      [{ ...right, left: -0.1 }, 0.9, undefined],
      [undefined, 0.9, undefined],
    ] as const) {
      region = box ? { type: "box", confidence, box } : undefined;
      const result = await lengthCheck([], "Can you check this one?", "UEFHRQ==", AbortSignal.timeout(1000), "pointer", { x: 75, y: 25 });
      assert.equal(result.long, true);
      assert.deepEqual(result.focusBox, expected);
    }
  });

  test("a slow check times out while the default tutor is still thinking", async () => {
    const { deps, calls } = fakes({ long: true, lengthMs: 200, tutorDelayMs: 100 });
    const ev = await run(longReq("is this right"), { ...deps, lengthTimeoutMs: 20 });
    assert.equal(tutorModel(ev), "fake-tutor");
    assert.ok(!calls.some((c) => c.kind === "long"));
  });

  test("a length verdict that arrives after the speculative first sentence cannot win during the action check", async () => {
    const { deps, calls } = fakes({ long: true, tutorText: "A complete sentence. ", lengthMs: 60, gateMs: 90 });
    const ev = await run(longReq("is this right"), deps);
    assert.equal(tutorModel(ev), "fake-tutor");
    assert.ok(!calls.some((c) => c.kind === "long"));
  });

  test("a long-task tutor that fails or returns anything other than a supported selection falls back", async () => {
    for (const sonnet of [
      "fail",
      "fallback",
      "Line one is right. Line two is wrong.",
      "What do you notice about your second derivative when you start from twenty four x minus two hundred?",
      "I should ask what changed from one line to the next. Can you walk me through your last step?",
      "last_step\nWhat do you notice about your second derivative when you start from twenty four x minus two hundred?",
      "line_4 + 24x - 200",
    ]) {
      const { deps, calls } = fakes({ long: true, sonnet, tutorDelayMs: 40 });
      const ev = await run(longReq("is this right"), deps);
      assert.equal(tutorModel(ev), "fake-tutor", sonnet);
      assert.deepEqual(spoken(ev), ["Nice start on line one.", "Take another look at your steps.", "Which one are you least sure about?"]);
      assert.equal(calls.filter((c) => c.kind === "tutor").length, 2);
      assert.ok(!calls.some((c) => c.kind === "tts" && c.text?.includes("derivative")));
      assert.ok(!ev.some((e) => e.type === "error"));
    }
  });

  test("an explicitly identified exercise clears earlier focus even when Haiku answers", async () => {
    const { deps } = fakes({ long: false, clearFocus: true, tutorDelayMs: 40 });
    const turn = { ...longReq("is exercise one right", true), focus_kind: "pointer", long_task_focus: { x: 20, y: 30 } } as const;
    const ev = await run(turn, deps);
    assert.equal(tutorModel(ev), "fake-tutor");
    assert.deepEqual(ev.filter((e) => e.type === "long_task_clear_focus"), [{ type: "long_task_clear_focus" }]);
    const excluded = await run({ ...turn, long_task_tutor: false }, deps);
    assert.ok(!excluded.some((e) => e.type === "long_task_clear_focus"));
  });

  test("no and stop: nothing is spoken and the long-task tutor never starts; filler skips the check", async () => {
    for (const gate of ["NO", "STOP"]) {
      const { deps, calls } = fakes({ gate, long: true });
      const ev = await run(longReq("what was the next one again"), deps);
      assert.deepEqual(ev.map((e) => e.type), ["gate", "done"]);
      assert.ok(!calls.some((c) => c.kind === "long"));
    }
    const { deps, calls } = fakes({ long: true });
    await run(longReq("um"), deps);
    await run(longReq("stop"), deps);
    assert.equal(calls.length, 0);
  });

  test("supported selections render localized app text with bounded line references", async () => {
    const { renderLongReply } = await import("../server/long-replies.ts");
    assert.equal(renderLongReply("confirm", "en"), "Yes, that's correct.");
    assert.equal(renderLongReply("confirm_not_wrong", "de"), "Dein schriftlicher Lösungsweg ist richtig.");
    assert.equal(renderLongReply("last_step", "fr"), "Qu'est-ce qui change entre tes deux dernières lignes ?");
    assert.equal(renderLongReply("line_4", "en"), "What changes in the step that leads to line 4?");
    assert.equal(renderLongReply("line_40", "de"), "Was ändert sich in dem Schritt, der zu Zeile 40 führt?");
    for (const bad of ["fallback", "line_1", "line_41", "line_4.5", "line_4\nconfirm", "line_4 + 24x", "constructor", "__proto__", "<say>last_step</say>", "Why did you forget to reverse the sign?"]) {
      assert.equal(renderLongReply(bad, "en"), null, bad);
    }
  });

  test("Sonnet requests a structured selection at medium effort and rejects malformed output", async (t) => {
    const { longTutor } = await import("../server/models/long.ts");
    let content = '{"reply":"line_4"}';
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      assert.equal(body.reasoning.effort, "medium");
      assert.deepEqual(body.provider, { data_collection: "deny", only: ["amazon-bedrock"] });
      const format = body.response_format;
      assert.equal(format.type, "json_schema");
      assert.equal(format.json_schema.strict, true);
      assert.equal(format.json_schema.schema.additionalProperties, false);
      assert.ok(format.json_schema.schema.properties.reply.enum.includes("line_4"));
      return Response.json({ choices: [{ finish_reason: "stop", message: { content } }] });
    });
    assert.equal((await longTutor([], AbortSignal.timeout(1000))).selection, "line_4");
    for (const malformed of ['{"reply":"line_4","analysis":"The answer is four."}', '{"reply":4}', '{"content":"line_4"}', 'The answer is four.\n{"reply":"line_4"}']) {
      content = malformed;
      await assert.rejects(longTutor([], AbortSignal.timeout(1000)), /invalid reply/);
    }
  });

  test("the image for the length check fits Jev without upscaling", async () => {
    const { longTaskImageWidth } = await import("../src/doc/snapshot.ts");
    for (const [w, h] of [[1400, 1980], [1960, 2772], [2450, 3465], [2450, 1400], [1400, 1569], [1983, 2807]]) {
      const width = longTaskImageWidth(w, h);
      assert.ok(width !== null);
      const height = Math.round((h * width) / w);
      assert.ok(Math.max(width, height) <= 1568 && Math.max(width, height) >= 1567, `${w}x${h} → ${width}x${height}`);
    }
    assert.equal(longTaskImageWidth(1400, 1980), 1109);
    assert.equal(longTaskImageWidth(900, 1272), 900);
    assert.equal(longTaskImageWidth(1568, 1000), 1568);
    assert.equal(longTaskImageWidth(280, 280), 280);
    assert.equal(longTaskImageWidth(280, 279), null);
    assert.equal(longTaskImageWidth(288, 204), null);
    assert.equal(longTaskImageWidth(1000, 8000), null);
  });

  test("a snapshot uses fresh and saved student marks ahead of newer tutor writing", async () => {
    const { snapshotPage } = await import("../src/doc/snapshot.ts");
    const width = 1109;
    const height = 1568;
    const newCanvas = () => {
      let label = "page";
      return {
        width,
        height,
        getContext: () => ({
          fillRect() {},
          drawImage(...args: unknown[]) {
            if (args.length === 9) label = `crop ${args[1]} ${args[2]}`;
          },
          setLineDash() {},
          strokeRect() {},
        }),
        toDataURL: () => `data:image/jpeg;base64,${Buffer.from(label).toString("base64")}`,
      };
    };
    const oldDocument = globalThis.document;
    globalThis.document = { createElement: newCanvas } as unknown as Document;
    try {
      const now = Date.now();
      const canvases = { pdf: newCanvas(), ink: newCanvas(), scale: 1 } as unknown as Parameters<typeof snapshotPage>[0];
      const meta = { id: 0, source: null, width, height };
      const strokes: Parameters<typeof snapshotPage>[2] = [
        { id: "long", page: 0, tool: "pointer", t: now - 3800, points: [[82, 1162, 0.5], [383, 1274, 0.5]], color: "pink", size: 6 },
        { id: "short", page: 0, tool: "pointer", t: now - 2400, points: [[80, 176, 0.5], [201, 284, 0.5]], color: "pink", size: 6 },
        { id: "green", page: 0, tool: "tutor", t: now - 500, points: [[82, 1162, 0.5], [383, 1274, 0.5]], color: "#0b7a4b", size: 6, text: "x < 4" },
      ];
      for (const priorCapture of [now - 5000, now - 3000]) {
        const snap = snapshotPage(canvases, meta, strokes, now - 1000, { since: priorCapture, focusStrokeId: "long" });
        assert.equal(snap.focus_kind, "none");
        assert.equal(snap.long_task_crop?.kind, "pointer");
        assert.deepEqual(snap.long_task_focus, { x: 13, y: 15 });
        assert.equal(snap.longTaskStrokeId, "short");
      }
      const retained = snapshotPage(canvases, meta, strokes, now - 1000, { since: now - 1200, focusStrokeId: "short" });
      assert.equal(retained.focus_kind, "none");
      assert.equal(retained.long_task_crop?.kind, "pointer");
      assert.deepEqual(retained.long_task_focus, { x: 13, y: 15 });
      const erased = snapshotPage(canvases, meta, strokes.filter((stroke) => stroke.id !== "short"), now - 1000, { since: now - 1200, focusStrokeId: "short" });
      assert.equal(erased.focus_kind, "none");
      const invalid = snapshotPage(canvases, meta, strokes, now - 100, { since: now - 100, focusStrokeId: "green" });
      assert.equal(invalid.focus_kind, "none");
      assert.equal(invalid.longTaskStrokeId, undefined);
      const consumed = snapshotPage(canvases, meta, strokes, now - 1000, { since: now - 1200 });
      assert.equal(consumed.focus_kind, "none");
      assert.equal(consumed.long_task_focus, undefined);
      const off = snapshotPage(canvases, meta, strokes, now - 1000);
      assert.equal(off.focus_kind, "none");
      assert.equal(off.long_task_image, undefined);

      const newerPen = { ...strokes[0], id: "pen", tool: "pen", t: now - 2000 } as const;
      const mixed = [strokes[1], newerPen, strokes[2]];
      const standard = snapshotPage(canvases, meta, mixed, now - 5000);
      const optedIn = snapshotPage(canvases, meta, mixed, now - 5000, { since: now - 5000 });
      assert.equal(optedIn.focus_kind, "pointer");
      assert.equal(optedIn.focus_image, standard.focus_image);
      assert.equal(optedIn.page_image, standard.page_image);
      assert.equal(optedIn.long_task_crop?.kind, "recent_ink");
      assert.notEqual(optedIn.long_task_crop?.image, standard.focus_image);
      assert.deepEqual(optedIn.long_task_focus, { x: 21, y: 78 });
      const shared = snapshotPage(canvases, meta, [strokes[1]], now - 5000, { since: now - 5000 });
      assert.equal(shared.long_task_crop, undefined);
      assert.equal(shared.focus_kind, "pointer");
      assert.deepEqual(shared.long_task_focus, { x: 13, y: 15 });
    } finally {
      globalThis.document = oldDocument;
    }
  });

  test("the server validates the optional long-task setting, page and focus fields", async () => {
    const { validLongTaskFields } = await import("../shared/schema.ts");
    assert.ok(validLongTaskFields({}) && validLongTaskFields({ long_task_tutor: true, long_task_image: "x" }) && validLongTaskFields({ long_task_tutor: false }));
    assert.ok(!validLongTaskFields({ long_task_tutor: "yes" }) && !validLongTaskFields({ long_task_tutor: true, long_task_image: 3 }) && !validLongTaskFields({ long_task_tutor: null }));
    assert.ok(validLongTaskFields({ long_task_focus: { x: 0, y: 100 } }));
    const focus = { x: 0, y: 100 };
    assert.ok(validLongTaskFields({ long_task_focus: focus, long_task_crop: { kind: "recent_ink", image: "UEFHRQ==" } }));
    assert.ok(!validLongTaskFields({ long_task_crop: { kind: "recent_ink", image: "UEFHRQ==" } }));
    for (const crop of [null, { kind: "none", image: "x" }, { kind: "pointer", image: "" }, { kind: "pointer", image: 3 }]) {
      assert.ok(!validLongTaskFields({ long_task_focus: focus, long_task_crop: crop }));
    }
    for (const focus of [{ x: 5 }, { x: "5", y: 10 }, { x: 110, y: 100 }, { x: 13, y: -4 }, { x: 0.5, y: 3 }, null]) {
      assert.ok(!validLongTaskFields({ long_task_focus: focus }));
    }
  });
});

describe("sentences and history", () => {
  test("SentenceSplitter: keeps decimals, joins very short sentences, flushes the rest", () => {
    const s = new SentenceSplitter();
    const out = [...s.push("Nice! You got 2.5 there. "), ...s.push("What about the next"), ...s.push(" line?")];
    assert.deepEqual(out, ["Nice! You got 2.5 there."]);
    assert.deepEqual(s.flush(), ["What about the next line?"]);
  });

  test("renderHistory marks unanswered student lines and interruptions", () => {
    const text = renderHistory([
      { role: "student", text: "minus three x is twelve", addressed: false },
      { role: "student", text: "why is this wrong" },
      { role: "tutor", text: "Take another…", interrupted: true },
    ]);
    assert.match(text, /Student \(not to the tutor, no reply\): minus three x is twelve/);
    assert.match(text, /Student: why is this wrong/);
    assert.match(text, /Tutor: Take another… \[the student interrupted here; the rest was not heard\]/);
  });

  test("history keeps the order things were said; a reply sits under its question", () => {
    const a = { role: "student" as const, text: "why is this wrong" };
    const b = { role: "student" as const, text: "" };
    let h: HistoryEntry[] = [a, b];
    assert.deepEqual(historyToSend(h), [a], "lines without text yet are not sent");
    h = insertAfter(h, a, { role: "tutor", text: "Look at line two." });
    b.text = "oh wait";
    assert.deepEqual(historyToSend(h).map((e) => e.text), ["why is this wrong", "Look at line two.", "oh wait"]);
  });

  test("heard(): played sentences, plus the start of the one that was cut off", () => {
    const t = newTurn(1, "why");
    t.sentences = ["Good start.", "Look at the step from line one to line two now.", "What did you do?"];
    t.played.add(0);
    t.done = true;
    const h = heard(t, { seq: 1, played: 0.5 });
    assert.equal(h.interrupted, true);
    assert.equal(h.text, "Good start. Look at the step from…");
    t.played.add(1).add(2);
    assert.deepEqual(heard(t, null), { text: t.sentences.join(" "), interrupted: false });

    const g = newTurn(2, "why");
    g.sentences = ["First.", "Second one here.", "Third."];
    g.played.add(1).add(2);
    g.done = true;
    assert.deepEqual(heard(g, null), { text: "Second one here. Third.", interrupted: true });

    const c = newTurn(3, "why");
    c.sentences = ["Played."];
    c.played.add(0);
    assert.deepEqual(heard(c, null, true), { text: "Played.", interrupted: true });
  });
});

describe("speech text", () => {
  test("forSpeech turns math symbols into words and leaves prose alone", async () => {
    const { forSpeech } = await import("../server/polly.ts");
    assert.equal(forSpeech("Look at -3x > 12 and x > -4."), "Look at minus 3x is greater than 12 and x is greater than minus 4.");
    assert.equal(forSpeech("Is 2*3 = 6? Check x^2."), "Is 2 times 3 equals 6? Check x to the power of 2.");
    assert.equal(forSpeech("A **well-known** step-by-step idea, right?"), "A well-known step-by-step idea, right?");
    assert.equal(forSpeech("Schau dir -3x ≥ 12 an.", "de"), "Schau dir minus 3x ist größer oder gleich 12 an.");
    assert.equal(forSpeech("So a-b and x + a, but x ≠ 2 and 2 × n."), "So a minus b and x plus a, but x is not equal to 2 and 2 times n.");
    assert.equal(forSpeech("The x-axis and a step-by-step check."), "The x-axis and a step-by-step check.");
    assert.equal(forSpeech("What is -(x + 1)?"), "What is minus (x plus 1)?");
    assert.equal(forSpeech("Is 2x + 3y = 12, after 2 h at 4h?"), "Is 2x plus 3 Y equals 12, after 2 h at 4 H?");
    assert.equal(forSpeech("It takes 2h30."), "It takes 2h30.");
    assert.equal(forSpeech("Regarde 5y.", "fr"), "Regarde 5y.");
    assert.equal(forSpeech("Is A+B the same as x · y?"), "Is A plus B the same as x times y?");
    assert.equal(forSpeech("And -A?"), "And minus A?");
  });
});
