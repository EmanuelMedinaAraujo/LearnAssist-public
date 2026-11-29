import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { HistoryEntry, PageLine, TurnEvent, TurnRequest } from "../shared/schema.ts";
import { annotator, hintsInARow, mayWrite, writeTools } from "../server/annotate.ts";
import { runTurn, type Deps } from "../server/pipeline.ts";
import { renderHistory, tutorUserText } from "../server/prompts.ts";
import { markPath, markTarget, occupied, pageLines, placeStep, promptLines, stillThere, writtenLines } from "../src/doc/lines.ts";
import type { Stroke } from "../src/doc/types.ts";
import { newTurn, tutorEntry } from "../src/tutor/session.ts";

const ask: HistoryEntry = { role: "student", text: "I don't get it" };
const hint = (text = "What changed between your last two lines?"): HistoryEntry => ({ role: "tutor", text });
const stuck = [ask, hint(), ask, hint(), ask, hint()];

const lines: PageLine[] = [
  { id: "P1", kind: "printed", box: [60, 130, 400, 160], text: "1. Solve: -3x + 7 > 19" },
  { id: "W1", kind: "written", box: [120, 200, 260, 235] },
];

describe("when the tutor may write the next step", () => {
  test("after three hints in a row", () => {
    assert.equal(mayWrite(stuck.slice(0, 4)), false);
    assert.equal(mayWrite(stuck), true);
  });

  test("a confirmation or a written step starts the count again", () => {
    assert.equal(hintsInARow([...stuck, ask, { role: "tutor", text: "Yes, that's all correct. Nice work!" }, ask, hint()]), 1);
    assert.equal(hintsInARow([...stuck, ask, { role: "tutor", text: "I wrote the next step. Can you explain it?", wrote: "x < -4" }, ask, hint()]), 1);
  });

  test("an interrupted reply without its question neither counts nor resets", () => {
    assert.equal(hintsInARow([...stuck, { role: "tutor", text: "Look at the…", interrupted: true }]), 3);
  });

  test("a newly named exercise starts a fresh hint count", () => {
    const previous: HistoryEntry[] = [{ role: "student", text: "Can you help with exercise 2?" }, ...stuck];
    assert.equal(mayWrite(previous, "I'm still stuck on exercise 2."), true);
    assert.equal(mayWrite(previous, "Can we do exercise 3?"), false);
    const switched: HistoryEntry[] = [...previous, { role: "student", text: "Can we do exercise 3?" }, hint()];
    assert.equal(hintsInARow(switched, "I still don't get it."), 1);
  });

  test("only then does the tutor get the write tool, the line list and the note", () => {
    assert.deepEqual(writeTools(lines, false), []);
    assert.deepEqual(writeTools(lines, true).map((t) => t.name), ["write_next_step"]);
    assert.deepEqual(writeTools([], true), []);
    const base = { lang: "en" as const, page_number: 1, focus_kind: "none" as const, history: [], utterance: "help" };
    assert.equal(tutorUserText({ ...base, lines }), tutorUserText(base), "an ordinary turn reads as it did without lines");
    assert.match(tutorUserText({ ...base, lines, canWrite: true }), /You may now write/);
    assert.match(tutorUserText({ ...base, lines, canWrite: true }), /P1 printed "1\. Solve: -3x \+ 7 > 19": left 60, top 130/);
    assert.match(tutorUserText({ ...base, lines: [{ id: "T1", kind: "tutor", box: [0, 0, 1, 1] }] }), /Green handwriting/);
    assert.match(renderHistory([{ role: "tutor", text: "Done.", wrote: "x < -4" }]), /wrote this step on the page: x < -4/);
  });
});

describe("tool calls", () => {
  test("unknown lines, repeats and a write that is not allowed are dropped", () => {
    const a = annotator(lines, false);
    assert.deepEqual(a({ tool: "point_at_line", input: { line: "W1" } }), { type: "mark", line: "W1", style: "circle" });
    assert.equal(a({ tool: "point_at_line", input: { line: "W1" } }), null);
    assert.equal(a({ tool: "point_at_line", input: { line: "W9" } }), null);
    assert.equal(a({ tool: "write_next_step", input: { after: "W1", text: "x < -4" } }), null);
    assert.equal(a({ tool: "point_at_line", input: null }), null);
  });

  test("one short step per reply", () => {
    const a = annotator(lines, true);
    assert.equal(a({ tool: "write_next_step", input: { after: "W1", text: "x".repeat(90) } }), null);
    assert.deepEqual(a({ tool: "write_next_step", input: { after: "W1", text: "$x <\n -4$" } }), { type: "write", after: "W1", text: "x < -4" });
    assert.equal(a({ tool: "write_next_step", input: { after: "W1", text: "x = 1" } }), null);
  });

  test("a term target is limited to the named handwriting box", () => {
    const mark = (line: string, target: number[]) => annotator(lines, false)({ tool: "point_at_line", input: { line, target } });
    assert.deepEqual(mark("W1", [100, 190, 160, 240]), { type: "mark", line: "W1", style: "circle", target: [120, 200, 160, 235] });
    assert.equal(mark("W1", [60, 130, 160, 160]), null);
    assert.deepEqual(mark("P1", [100, 130, 160, 160]), { type: "mark", line: "P1", style: "circle" });
  });

  const run = async (history: HistoryEntry[], point: Deps["point"], context: Partial<TurnRequest> = {}, reply = "Take another look at your last line.") => {
    const seen: { tools?: { name: string }[]; effort?: string } = {};
    const deps: Deps = {
      gate: (async () => ({ word: "YES", use: { role: "gate", model: "fake", ms: 1 } })) as Deps["gate"],
      stream: async function* (_role: string, o: typeof seen) {
        Object.assign(seen, { tools: o.tools, effort: o.effort });
        yield reply;
        if (o.tools) yield { tool: "write_next_step", input: { after: "W1", text: "x < -4" } };
      } as Deps["stream"],
      synthesize: (async () => ({ audio: "", use: { role: "tts", model: "fake", ms: 1 } })) as Deps["synthesize"],
      nextAck: (async () => null) as Deps["nextAck"],
      lengthCheck: async () => { throw new Error("Unexpected length check"); },
      longTutor: async () => { throw new Error("Unexpected long-task tutor"); },
      point,
    };
    const req: TurnRequest = { utterance: "I still don't get it", typed: true, lang: "en", voice: "v", history, lines, page_image: "UEFHRQ==", focus_image: null, focus_kind: "none", page_number: 1, ...context };
    const events: TurnEvent[] = [];
    await runTurn(req, (e) => events.push(e), { signal: new AbortController().signal, deps });
    return { events, seen };
  };
  const pointAtW1: Deps["point"] = async ({ reply }) => {
    assert.equal(reply, "Take another look at your last line.");
    return { calls: [{ tool: "point_at_line", input: { line: "W1" } }], use: { role: "pointer", model: "fake", ms: 1 } };
  };
  const types = (events: TurnEvent[]) => events.map((e) => e.type).filter((t) => t !== "audio" && t !== "gate");

  test("an ordinary turn: no tools for the tutor, the line it mentions is picked from its reply", async () => {
    const { events, seen } = await run([], pointAtW1);
    assert.equal(seen.tools, undefined);
    assert.equal(seen.effort, undefined);
    assert.deepEqual(types(events), ["sentence", "mark", "reply", "done"]);
    assert.deepEqual(events.find((e) => e.type === "mark"), { type: "mark", line: "W1", style: "circle" });
  });

  test("a stuck turn: the tutor may write, with more effort; the sentence comes first", async () => {
    const { events, seen } = await run(stuck, pointAtW1);
    assert.deepEqual(seen.tools?.map((t) => t.name), ["write_next_step"]);
    assert.equal(seen.effort, "medium");
    assert.deepEqual(types(events), ["sentence", "write", "mark", "reply", "done"]);
  });

  test("a failing pointer call does not touch the reply", async () => {
    const { events } = await run([], async () => {
      throw new Error("throttled");
    });
    assert.deepEqual(types(events), ["sentence", "reply", "done"]);
  });

  test("after an exercise correction, marks outside the new exercise are discarded", async () => {
    const worksheet: PageLine[] = [
      { id: "P4", kind: "printed", box: [84, 280, 410, 293], text: "2. Expand (x + 4)^2" },
      { id: "P5", kind: "printed", box: [84, 410, 395, 423], text: "3. Add 2/3 + 1/4" },
      { id: "P6", kind: "printed", box: [84, 540, 425, 553], text: "4. Differentiate" },
      { id: "P7", kind: "printed", box: [84, 680, 605, 694], text: "5. Solve the system" },
      { id: "W1", kind: "written", box: [110, 451, 210, 515] },
      { id: "W2", kind: "written", box: [151, 738, 225, 891] },
    ];
    const history: HistoryEntry[] = [
      { role: "student", text: "On 2. Is this correct?" },
      { role: "tutor", text: "I don't see any written work for exercise 2 yet." },
      { role: "student", text: "Oh sorry I meant 3.", addressed: false },
    ];
    const { events } = await run(history, async ({ exercise, lines }) => {
      assert.equal(exercise, 3);
      assert.deepEqual(lines.map((line) => line.id), ["P5", "W1"]);
      return {
        calls: [
          { tool: "point_at_line", input: { line: "W2" } },
          { tool: "point_at_line", input: { line: "W1" } },
        ],
        use: { role: "pointer", model: "fake", ms: 1 },
      };
    }, { lines: worksheet, utterance: "Oh sorry I meant 3. Can you help me?" });
    assert.deepEqual(events.filter((event) => event.type === "mark"), [{ type: "mark", line: "W1", style: "circle" }]);
  });

  test("the pointer uses the current reply's exercise and requires a box for the middle term", async () => {
    const worksheet: PageLine[] = [
      { id: "P4", kind: "printed", box: [84, 280, 425, 293], text: "2. Expand (x + 4)^2" },
      { id: "P6", kind: "printed", box: [84, 540, 425, 553], text: "4. Differentiate" },
      { id: "W1", kind: "written", box: [195, 304, 406, 343] },
      { id: "W2", kind: "written", box: [165, 585, 395, 624] },
    ];
    const target = [277, 313, 321, 343];
    const reply = "Let's look at exercise 2 together. Look at your middle term.";
    for (const utterance of ["What about exercise, too?", "What about this one?"]) {
      const { events } = await run([{ role: "tutor", text: "Yes, your work for exercise 4 is correct." }], async ({ exercise, lines, term }) => {
        assert.equal(exercise, 2);
        assert.equal(term, true);
        assert.deepEqual(lines.map((line) => line.id), ["P4", "W1"]);
        return {
          calls: [
            { tool: "point_at_line", input: { line: "W2" } },
            { tool: "point_at_line", input: { line: "W1" } },
            { tool: "point_at_line", input: { line: "W1", target } },
          ],
          use: { role: "pointer", model: "fake", ms: 1 },
        };
      }, { lines: worksheet, utterance }, reply);
      assert.deepEqual(events.filter((event) => event.type === "mark"), [{ type: "mark", line: "W1", style: "circle", target }]);
    }
  });

  test("a missing exercise on a numbered page cannot use another exercise's lines", async () => {
    const worksheet: PageLine[] = [...lines, { id: "P2", kind: "printed", box: [60, 400, 400, 430], text: "2. Expand (x + 4)^2" }];
    let pointed = false;
    const { events, seen } = await run(stuck, async (options) => {
      pointed = true;
      return pointAtW1(options);
    }, { lines: worksheet, utterance: "Can you help with exercise 3?" });
    assert.equal(seen.tools, undefined);
    assert.equal(pointed, false);
    assert.deepEqual(types(events), ["sentence", "reply", "done"]);
  });
});

const stroke = (x0: number, y0: number, x1: number, y1: number, tool: Stroke["tool"] = "pen"): Stroke => ({
  id: `${x0}-${y0}`,
  page: 0,
  tool,
  color: "#000",
  size: 2,
  points: [
    [x0, y0, 0.5],
    [x1, y1, 0.5],
  ],
  t: 0,
});

describe("lines on the page", () => {
  test("strokes next to each other are one line, a flat minus sign included", () => {
    const got = writtenLines([stroke(100, 110, 108, 110), stroke(112, 100, 124, 120), stroke(130, 102, 140, 118), stroke(102, 140, 120, 160), stroke(400, 100, 420, 120)]);
    assert.equal(got.length, 3);
    assert.deepEqual([got[0].x0, got[0].x1], [99, 141]);
  });

  test("ids, kinds and positions on a 0 to 1000 scale; pointer marks are not lines", () => {
    const meta = { id: 0, source: null, width: 500, height: 1000, text: [{ x0: 50, y0: 50, x1: 250, y1: 70, text: "1. Solve" }] };
    const tutor: Stroke = { ...stroke(100, 300, 180, 300, "tutor"), size: 20, text: "x < -4" };
    const boxes = pageLines(meta, [stroke(100, 100, 150, 130), stroke(100, 500, 300, 520, "pointer"), tutor, { ...stroke(1, 1, 2, 2), page: 1 }]);
    assert.deepEqual(boxes.map((l) => l.id), ["P1", "W1", "T1"]);
    assert.deepEqual(promptLines(meta, boxes)[0], { id: "P1", kind: "printed", box: [100, 50, 500, 70], text: "1. Solve" });
  });

  test("a step goes below its line and past whatever is already there", () => {
    const page = { width: 600, height: 800 };
    const anchor = { x0: 100, y0: 100, x1: 180, y1: 124 };
    const below = { x0: 100, y0: 130, x1: 170, y1: 154 };
    const box = placeStep(anchor, [anchor, below], page, 90, 20);
    assert.ok(box);
    assert.equal(box.x0, 100);
    assert.ok(box.y0 >= below.y1);
    const full = placeStep(anchor, [anchor, { x0: 0, y0: 125, x1: 200, y1: 800 }], page, 90, 20);
    assert.ok(full);
    assert.ok(full.x0 > anchor.x1, "no room below: beside it");
  });

  test("the fraction expression is one line and its next step stays above exercise 4", () => {
    const heading = { x0: 50, y0: 345, x1: 235, y1: 359, text: "3. Add the fractions: 2/3 + 1/4" };
    const next = { x0: 50, y0: 454, x1: 247, y1: 468, text: "4. Differentiate" };
    const page = { id: 0, source: null, width: 595, height: 842, text: [heading, next] };
    const ink = [
      stroke(155, 380, 175, 400), stroke(157, 407, 177, 407), stroke(155, 413, 173, 432),
      stroke(182, 403, 194, 403), stroke(188, 398, 188, 413),
      stroke(197, 382, 211, 403), stroke(198, 408, 219, 405), stroke(200, 414, 217, 442),
    ];
    const rows = writtenLines(ink);
    assert.deepEqual(rows, [{ x0: 154, y0: 379, x1: 220, y1: 443 }]);
    const step = placeStep(rows[0], occupied(page, ink), page, 172, 27);
    assert.ok(step);
    assert.ok(step.x0 > rows[0].x1);
    assert.ok(step.y1 < next.y0);
    assert.equal(placeStep(rows[0], [{ x0: 0, y0: heading.y1, x1: page.width, y1: next.y0 }], page, 172, 27), null);
  });

  test("a middle-term mark includes the whole selected strokes", () => {
    const page = { id: 0, source: null, width: 1000, height: 1000 };
    const strokes = [stroke(80, 110, 105, 130), stroke(126, 110, 140, 130), stroke(142, 113, 152, 125), stroke(170, 110, 186, 130)];
    const [line] = pageLines(page, strokes);
    assert.deepEqual(markTarget(line, [129, 113, 148, 125], page, strokes), { x0: 125, y0: 109, x1: 153, y1: 131 });
  });

  test("a middle-term mark fits between nearby symbols", () => {
    const page = { id: 0, source: null, width: 1000, height: 1000 };
    const strokes = [stroke(100, 100, 109, 125), stroke(115, 102, 125, 123), stroke(131, 105, 140, 126)];
    const [line] = pageLines(page, strokes);
    assert.deepEqual(markTarget(line, [116, 107, 124, 119], page, strokes), { x0: 114, y0: 101, x1: 126, y1: 124, leftPad: 2, rightPad: 2 });
    assert.equal(markTarget(line, [111, 107, 113, 119], page, strokes), null);
  });

  test("an erased line is not highlighted; placement looks at every line, not only the ones sent", () => {
    const meta = { id: 0, source: null, width: 600, height: 4000 };
    const many = Array.from({ length: 70 }, (_, i) => stroke(10, i * 40, 60, i * 40 + 20));
    assert.equal(pageLines(meta, many).length, 60);
    assert.equal(occupied(meta, many).length, 70);
    const first = pageLines(meta, many.slice(0, 1))[0];
    assert.equal(stillThere(first, pageLines(meta, many)), false);
    assert.equal(stillThere(first, pageLines(meta, many.slice(0, 1))), true);
  });

  test("the circle starts at the left and surrounds the line", () => {
    const box = { x0: 10, y0: 10, x1: 50, y1: 30 };
    assert.equal(markPath(box), "M 4 17 L 4 16 Q 4 4 16 4 L 44 4 Q 56 4 56 16 L 56 24 Q 56 36 44 36 L 16 36 Q 4 36 4 24 L 4 23");
  });

  test("a written step is kept in the history even if nothing of the reply was heard", () => {
    const t = newTurn(1);
    assert.equal(tutorEntry(t, { text: "", interrupted: true }), null);
    t.wrote = "x < -4";
    assert.deepEqual(tutorEntry(t, { text: "", interrupted: true }), { role: "tutor", text: "…", interrupted: true, wrote: "x < -4" });
  });
});
