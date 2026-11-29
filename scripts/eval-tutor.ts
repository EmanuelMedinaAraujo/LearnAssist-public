import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { HistoryEntry, TurnRequest } from "../shared/schema.ts";
import { modelFor, stream } from "../server/models/bedrock.ts";

const arg = (name: string, dflt: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const RUNS = Number(arg("runs", "1"));
const PROMPTS = resolve(arg("prompts", "server/prompts.ts"));
const JUDGE = process.env.JUDGE_MODEL ?? "anthropic/claude-sonnet-5.5";
const DIR = "tests/fixtures/socratic";

type Expected =
  | { mode: "verdict"; word: string; reject: string[] }
  | { mode: "socratic" | "clarify"; criterion: string; example: string; reject: string[] };
interface Case {
  id: string;
  worksheet: string;
  utterance: string;
  history: HistoryEntry[];
  expected: Expected;
}
const data = JSON.parse(readFileSync(`${DIR}/cases.json`, "utf8")) as {
  instructions: Record<string, string>;
  worksheets: Record<string, { pageImage: string; exercises: unknown[]; answerKey: unknown[] }>;
  cases: Case[];
};
const prompts = (await import(pathToFileURL(PROMPTS).href)) as typeof import("../server/prompts.ts");

async function tutor(c: Case): Promise<{ text: string; ms: number }> {
  const ws = data.worksheets[c.worksheet];
  const req: TurnRequest = {
    utterance: c.utterance,
    typed: false,
    lang: "en",
    voice: "Ruth:generative",
    history: c.history,
    page_image: readFileSync(`${DIR}/${ws.pageImage}`).toString("base64"),
    focus_image: null,
    focus_kind: "none",
    page_number: 1,
  };
  const t0 = Date.now();
  let text = "";
  const use = {};
  for await (const d of stream("tutor", {
    system: prompts.TUTOR_SYSTEM,
    parts: [
      { type: "image", data: req.page_image },
      { type: "text", text: prompts.tutorUserText(req) },
    ],
    maxTokens: 2000,
    signal: AbortSignal.timeout(60_000),
    use,
  }))
    text += d;
  return { text: text.trim(), ms: Date.now() - t0 };
}

async function judge(c: Case, reply: string): Promise<{ pass: boolean; reason: string }> {
  const ws = data.worksheets[c.worksheet];
  const e = c.expected;
  const rules =
    e.mode === "verdict"
      ? `The student's work is correct. The reply must CONFIRM it: it starts with "${e.word}", may congratulate or praise briefly, and must NOT ask any question, give a next step, restate or reveal the final answer, or explain a rule.`
      : e.mode === "clarify"
        ? `${data.instructions.clarify}\nCriterion: ${e.criterion}\nExample of a passing reply: ${e.example}`
        : `${data.instructions.socratic}\nCriterion: ${e.criterion}\nExample of a passing reply: ${e.example}`;
  const prompt = `You grade one reply of a Socratic math tutor that speaks to a student. Be strict but fair: accept any reply that meets the rules, even if worded differently from the example.

Worksheet (what the tutor saw): ${JSON.stringify(ws.exercises)}
Answer key (evaluator only): ${JSON.stringify(ws.answerKey)}
Conversation before: ${c.history.length ? c.history.map((h) => `${h.role}: ${h.text}`).join(" | ") : "(none)"}
Student said: "${c.utterance}"

Rules for this case:
${rules}
Replies like these must FAIL: ${e.reject.map((r) => JSON.stringify(r)).join(", ")}

Tutor's reply: ${JSON.stringify(reply)}

Answer with JSON only: {"pass": true|false, "reason": "<one short sentence>"}`;
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model: JUDGE, messages: [{ role: "user", content: prompt }], max_tokens: 1500, reasoning: { effort: "low" }, provider: { data_collection: "deny" } }),
  });
  if (!res.ok) throw new Error(`judge ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const out = ((await res.json()) as { choices: { message: { content: string } }[] }).choices[0].message.content;
  const m = out.match(/\{[\s\S]*\}/);
  return m ? (JSON.parse(m[0]) as { pass: boolean; reason: string }) : { pass: false, reason: `unparseable judge output: ${out.slice(0, 80)}` };
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
console.log(`tutor ${modelFor("tutor")} (effort ${process.env.TUTOR_EFFORT || "low"}), prompts ${arg("prompts", "server/prompts.ts")}, judge ${JUDGE}, ${RUNS} run(s)\n`);
let pass = 0, total = 0;
const lengths: number[] = [], times: number[] = [];
for (const c of data.cases) {
  for (let r = 0; r < RUNS; r++) {
    const { text, ms } = await tutor(c);
    let verdict: { pass: boolean; reason: string };
    if (c.expected.mode === "verdict") {
      const first = text.replace(/^[^\p{L}]+/u, "").split(/[\s,.!]/)[0].toLowerCase();
      if (first !== c.expected.word.toLowerCase()) verdict = { pass: false, reason: `starts with "${first}", expected "${c.expected.word}"` };
      else if (text.includes("?")) verdict = { pass: false, reason: "asks a question after confirming" };
      else verdict = await judge(c, text);
    } else verdict = await judge(c, text);
    total++;
    if (verdict.pass) pass++;
    lengths.push(words(text));
    times.push(ms);
    console.log(`${verdict.pass ? "✓" : "✗"} ${c.id.padEnd(38)} ${c.expected.mode.padEnd(8)} ${String(words(text)).padStart(3)} words ${String(ms).padStart(5)} ms  ${JSON.stringify(text)}${verdict.pass ? "" : `\n    → ${verdict.reason}`}`);
  }
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log(`\n${pass}/${total} passed · median ${median(lengths)} words (max ${Math.max(...lengths)}) · median ${median(times)} ms`);
