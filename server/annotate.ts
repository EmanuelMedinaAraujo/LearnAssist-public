import type { Annotation, HistoryEntry, PageLine } from "../shared/schema.ts";
import type { ToolCall, ToolSpec } from "./models/bedrock.ts";
import { exerciseReference } from "./worksheet.ts";

export const HINTS_BEFORE_WRITING = 3;
const MAX_MARKS = 2;
const MAX_STEP_CHARS = 60;

const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const EXPONENT = /\^(?:\{([-−]?\d+)\}|\(([-−]?\d+)\)|([-−]?\d+)(?![\p{L}\d]|[.,]\d))/gu;

const raiseExponents = (math: string) => math.replace(EXPONENT, (_m, ...groups: string[]) => [...(groups[0] ?? groups[1] ?? groups[2])].map((c) => RAISED[Number(c)] ?? "⁻").join(""));

export function hintsInARow(history: HistoryEntry[], utterance = ""): number {
  let n = 0;
  let exercise: number | undefined;
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    if (h.role === "student" && h.addressed === false) continue;
    const named = exerciseReference(h.text, h.role === "student" ? history.slice(0, i) : []);
    if (named !== undefined && named !== exercise) {
      n = 0;
      exercise = named;
    }
    if (h.role !== "tutor") continue;
    if (h.wrote || (!h.interrupted && !h.text.includes("?"))) n = 0;
    else if (h.text.includes("?")) n++;
  }
  const named = exerciseReference(utterance, history);
  return named !== undefined && named !== exercise ? 0 : n;
}

export const mayWrite = (history: HistoryEntry[], utterance = "") => hintsInARow(history, utterance) >= HINTS_BEFORE_WRITING;

const POINT_NAME = "point_at_line";
const WRITE_NAME = "write_next_step";

export const pointsAtTerm = (reply: string): boolean => /\b(?:first|second|third|middle|last|constant|linear|quadratic) terms?\b/i.test(reply);

const lineId = (lines: PageLine[], description: string) => ({ type: "string", enum: lines.map((l) => l.id), description });

export const pointTool = (lines: PageLine[], term: boolean): ToolSpec => ({
  name: POINT_NAME,
  description: "Briefly circle one line or a specific term in the student's handwriting.",
  schema: {
    type: "object",
    properties: {
      line: lineId(lines, "line id from the list of lines"),
      target: {
        type: "array",
        description: "Only when the reply refers to a specific term in a handwritten line: the tight box around just that term, in the order left, top, right, bottom, on the same 0 to 1000 page scale as the line boxes. Omit for a whole line.",
        items: { type: "number", minimum: 0, maximum: 1000 },
        minItems: 4,
        maxItems: 4,
      },
    },
    required: term ? ["line", "target"] : ["line"],
  },
});

const writeTool = (lines: PageLine[]): ToolSpec => ({
  name: WRITE_NAME,
  description: "Write the single next solution step onto the student's page. It does not replace speaking.",
  schema: {
    type: "object",
    properties: {
      after: lineId(lines, "line id to write below: the last correct line of the student's work, or the printed task itself"),
      text: { type: "string", description: "exactly one line of math in plain Unicode, no LaTeX, no words, for example 3x = 14 \u2212 2. Never the final answer of the exercise: give the expression before calculating it" },
    },
    required: ["after", "text"],
  },
});

export const writeTools = (lines: PageLine[], canWrite: boolean): ToolSpec[] => (canWrite && lines.length ? [writeTool(lines)] : []);

export function annotator(lines: PageLine[], canWrite: boolean, term = false): (call: ToolCall) => Annotation | null {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const marked = new Set<string>();
  let wrote = false;
  return (call) => {
    const x = (call.input ?? {}) as Record<string, unknown>;
    if (call.tool === POINT_NAME) {
      const line = typeof x.line === "string" ? byId.get(x.line) : undefined;
      if (!line || marked.has(line.id) || marked.size >= MAX_MARKS) return null;
      const target = line.kind === "written" ? targetWithin(x.target, line.box) : undefined;
      if (line.kind === "written" && x.target !== undefined && !target) return null;
      if (term && (!target || (target[0] === line.box[0] && target[2] === line.box[2]))) return null;
      marked.add(line.id);
      return { type: "mark", line: line.id, style: "circle", ...(target ? { target } : {}) };
    }
    if (call.tool === WRITE_NAME) {
      if (!canWrite || wrote || typeof x.after !== "string" || !byId.has(x.after) || typeof x.text !== "string") return null;
      const text = raiseExponents(x.text.replace(/\$/g, "").replace(/\s+/g, " ").trim());
      if (!text || text.length > MAX_STEP_CHARS) return null;
      wrote = true;
      return { type: "write", after: x.after, text };
    }
    return null;
  };
}

function targetWithin(value: unknown, box: PageLine["box"]): PageLine["box"] | undefined {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((v) => typeof v === "number" && Number.isFinite(v))) return;
  const [left, top, right, bottom] = box;
  const [x0, y0, x1, y1] = [Math.max(left, value[0]), Math.max(top, value[1]), Math.min(right, value[2]), Math.min(bottom, value[3])];
  if (x0 < x1 && y0 < y1) return [x0, y0, x1, y1];
}
