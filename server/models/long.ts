import type { FocusKind, HistoryEntry, LongTaskFocus, ModelUse, PageLine } from "../../shared/schema.ts";
import { LONG_REPLY_IDS } from "../long-replies.ts";
import { FOCUSED_EXERCISE_BOX, FOCUSED_LENGTH_QUESTION, LENGTH_QUESTION, LONG_TUTOR_SYSTEM, SINGLE_TASK_QUESTION, TASK_TARGET_QUESTION, gateState } from "../prompts.ts";
import type { Part } from "./bedrock.ts";

export const LENGTH_MODEL = "typesafe/jev-1.14";
export const LONG_TUTOR_MODEL = "anthropic/claude-sonnet-5.5";
export type LengthTarget = "focus" | "explicit" | "single";

const post = (url: string, body: object, signal: AbortSignal) =>
  fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

const jpegUrl = (data: string) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${data}` } });

const OUTSIDE_SINGLE_EXERCISE = [
  /^(?:are|were) (?:(?:they|these|those) )?both (?:of (?:these|those|them) )?(?:right|correct|wrong|okay)[.!?]*$/iu,
  /^(?:can|could|would) you (?:check|review) (?:both|all) (?:the |my )?(?:exercises|questions|problems|tasks)[.!?]*$/iu,
  /^(?:is|was) everything on (?:this|the|that) (?:page|sheet|worksheet) (?:right|correct|wrong|okay)[.!?]*$/iu,
  /^(?:what|how) about (?:the )?(?:other|next|unmarked) (?:one|exercise|problem|question|task)[.!?]*$/iu,
  /^(?:what|how) about the one (?:i|we) (?:wasn['’]t|didn['’]t|was not|did not) (?:pointing at|point at|mark|circle)[.!?]*$/iu,
  /^(?:can|could|would) you check the (?:work|exercise|problem) (?:above|below|beside) (?:the|my) (?:mark|circle)[.!?]*$/iu,
  /^(?:stimmen|sind) beide (?:aufgaben|übungen)(?: richtig)?[.!?]*$/iu,
  /^est-ce que les deux (?:exercices|problèmes) sont corrects\s*[.!?]*$/iu,
];

interface DecisionAnswer {
  type?: unknown;
  choice?: unknown;
  probabilities?: Record<string, unknown>;
  box?: { left?: unknown; top?: unknown; right?: unknown; bottom?: unknown };
  confidence?: unknown;
}

async function decisions(questions: Record<string, object>, state: unknown, signal: AbortSignal) {
  const res = await post(
    "https://openrouter.ai/api/alpha/decisions",
    { model: LENGTH_MODEL, state, questions, provider: { data_collection: "deny" } },
    signal,
  );
  if (!res.ok) throw new Error(`Jev check HTTP ${res.status}`);
  const d = (await res.json()) as { answers?: Record<string, DecisionAnswer> };
  return d.answers;
}

function focusState(position?: LongTaskFocus): string {
  if (!position) return "No active worksheet focus.";
  const area = position.y <= 33 ? "near the top" : position.y >= 67 ? "near the bottom" : "in the middle";
  return `Active worksheet focus: the blue dashed rectangle ${area} of the page, at ${position.x}% from the left and ${position.y}% from the top. Disregard pink marks around other work.`;
}

export async function lengthCheck(history: HistoryEntry[], utterance: string, image: string, signal: AbortSignal, focus: FocusKind, position?: LongTaskFocus): Promise<{ long: boolean; clearFocus: boolean; target?: LengthTarget; focusBox?: PageLine["box"]; use?: ModelUse }> {
  const current = utterance.trim().replace(/\s+/g, " ");
  if (OUTSIDE_SINGLE_EXERCISE.some((pattern) => pattern.test(current))) return { long: false, clearFocus: true };
  const t0 = Date.now();
  const activeFocus = focus === "pointer" || focus === "recent_ink" ? position : undefined;
  const questions: Record<string, object> = activeFocus
    ? { length: LENGTH_QUESTION, target: TASK_TARGET_QUESTION, focused_length: FOCUSED_LENGTH_QUESTION, focused_box: FOCUSED_EXERCISE_BOX }
    : { length: LENGTH_QUESTION, target: SINGLE_TASK_QUESTION };
  const answers = await decisions(
    questions,
    [focusState(activeFocus), gateState(history, utterance), jpegUrl(image)],
    signal,
  );
  const choice = answers?.target?.choice;
  const target = activeFocus
    ? choice === "focus" || choice === "explicit" ? choice : undefined
    : choice === "single" ? choice : undefined;
  const selected = target === "focus" ? answers?.focused_length : target ? answers?.length : undefined;
  const targetScore = target ? answers?.target?.probabilities?.[target] : undefined;
  const long = selected?.choice === "long" && aboveThreshold(targetScore, 0.6) && aboveThreshold(selected.probabilities?.long, 0.8);
  return {
    long,
    target,
    focusBox: long && target === "focus" && activeFocus ? readFocusBox(answers?.focused_box, activeFocus) : undefined,
    clearFocus: choice === "explicit" || choice === "outside_focus" || (choice === "context" && !!activeFocus),
    use: { role: "length", model: LENGTH_MODEL, ms: Date.now() - t0 },
  };
}

function aboveThreshold(score: unknown, threshold: number): score is number {
  return typeof score === "number" && score >= threshold && score <= 1;
}

function readFocusBox(answer: DecisionAnswer | undefined, focus: LongTaskFocus): PageLine["box"] | undefined {
  if (answer?.type !== "box" || !aboveThreshold(answer.confidence, 0.45)) return;
  const box = [answer.box?.left, answer.box?.top, answer.box?.right, answer.box?.bottom];
  if (!box.every((edge) => aboveThreshold(edge, 0))) return;
  const [left, top, right, bottom] = box;
  const x = focus.x / 100;
  const y = focus.y / 100;
  if (left >= right || top >= bottom || x < left || x > right || y < top || y > bottom) return;
  return [left * 1000, top * 1000, right * 1000, bottom * 1000];
}

interface Completion {
  choices?: { finish_reason?: string; message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } };
}

export async function longTutor(parts: Part[], signal: AbortSignal): Promise<{ selection: string; use: ModelUse }> {
  const t0 = Date.now();
  const res = await post(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      model: LONG_TUTOR_MODEL,
      max_tokens: 4000,
      reasoning: { effort: "medium" },
      provider: { data_collection: "deny", only: ["amazon-bedrock"] },
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "tutor_reply",
          strict: true,
          schema: {
            type: "object",
            properties: { reply: { type: "string", enum: LONG_REPLY_IDS } },
            required: ["reply"],
            additionalProperties: false,
          },
        },
      },
      messages: [
        { role: "system", content: LONG_TUTOR_SYSTEM },
        { role: "user", content: parts.map((p) => (p.type === "text" ? p : jpegUrl(p.data))) },
      ],
    },
    AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  );
  if (!res.ok) throw new Error(`long-task tutor HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = (await res.json()) as Completion;
  const choice = d.choices?.[0];
  const content = choice?.message?.content;
  if (choice?.finish_reason !== "stop" || typeof content !== "string") throw new Error(`long-task tutor gave no complete answer (${choice?.finish_reason ?? "no choice"})`);
  let parsed: { reply?: unknown } | null;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("long-task tutor gave an invalid reply");
  }
  if (!parsed || typeof parsed.reply !== "string" || Object.keys(parsed).length !== 1) throw new Error("long-task tutor gave an invalid reply");
  const u = d.usage;
  const tokens = u && {
    input: u.prompt_tokens ?? 0,
    cacheRead: u.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWrite: u.prompt_tokens_details?.cache_write_tokens ?? 0,
    output: u.completion_tokens ?? 0,
  };
  return { selection: parsed.reply, use: { role: "tutor", model: LONG_TUTOR_MODEL, ms: Date.now() - t0, tokens } };
}
