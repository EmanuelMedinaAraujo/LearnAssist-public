import "dotenv/config";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import type { HistoryEntry } from "../shared/schema.ts";
import { bedrockClient } from "../server/aws.ts";
import { GATE_QUESTION as QUESTION, GATE_SYSTEM, gateState, gateUserText } from "../server/prompts.ts";

type Want = "YES" | "NO" | "STOP";
const T_Q: HistoryEntry = { role: "tutor", text: "Good start. What did you do to get from your first line to your second?" };
const ASKED: HistoryEntry[] = [{ role: "student", text: "why is this wrong" }, T_Q];
const CASES: { name: string; history: HistoryEntry[]; utterance: string; want: Want }[] = [
  { name: "direct question", history: [], utterance: "how do I solve number two", want: "YES" },
  { name: "stuck", history: [], utterance: "I'm stuck", want: "YES" },
  { name: "is this right", history: [], utterance: "is this right", want: "YES" },
  { name: "reply to tutor question", history: ASKED, utterance: "because it's negative", want: "YES" },
  { name: "thinking aloud", history: [], utterance: "minus three x is twelve ok", want: "NO" },
  { name: "reading the task", history: [], utterance: "solve the inequality minus three x plus seven is greater than nineteen", want: "NO" },
  { name: "filler", history: [], utterance: "um okay", want: "NO" },
  { name: "talking to someone else", history: [], utterance: "mom can you close the door", want: "NO" },
  {
    name: "already answered + thanks",
    history: [
      { role: "student", text: "what does expand mean" },
      { role: "tutor", text: "Expand means you multiply out the brackets so there are no brackets left. What do you get for x plus 4 times x plus 4?" },
    ],
    utterance: "ok thanks",
    want: "NO",
  },
  { name: "earlier unanswered, still lost", history: [{ role: "student", text: "why does it turn around here", addressed: false }], utterance: "hm I still don't get it", want: "YES" },
  { name: "no punctuation question", history: [], utterance: "wait so do i divide by minus three or what", want: "YES" },
  { name: "statement-question", history: [], utterance: "I don't get why the fractions need the same bottom number", want: "YES" },
  { name: "German: help request", history: [], utterance: "kannst du mir bei der zweiten aufgabe helfen", want: "YES" },
  { name: "French: thinking aloud", history: [], utterance: "deux tiers plus un quart alors douze comme dénominateur", want: "NO" },
  { name: "stop", history: ASKED, utterance: "stop", want: "STOP" },
  { name: "stop talking, try alone", history: ASKED, utterance: "okay okay stop talking please I want to try it alone", want: "STOP" },
  { name: "never mind, got it", history: ASKED, utterance: "never mind I got it", want: "STOP" },
  { name: "be quiet", history: ASKED, utterance: "you can be quiet now", want: "STOP" },
  { name: "let me do it myself", history: ASKED, utterance: "let me do it myself", want: "STOP" },
  { name: "German: stop", history: ASKED, utterance: "hör auf", want: "STOP" },
  { name: "answer with 'sign has to change'", history: ASKED, utterance: "I divided by minus three so the sign has to change right", want: "YES" },
  { name: "'stop' to someone else", history: ASKED, utterance: "stop the timer mom", want: "NO" },
];

type Model = { label: string; call: (h: HistoryEntry[], u: string) => Promise<{ answer: string; cost?: number }> };

const novaMicro: Model = {
  label: "bedrock nova-micro (prompt, one word)",
  async call(h, u) {
    const r = await bedrockClient().send(
      new ConverseCommand({
        modelId: "eu.amazon.nova-micro-v1:0",
        system: [{ text: GATE_SYSTEM }],
        messages: [{ role: "user", content: [{ text: gateUserText(h, u) }] }],
        inferenceConfig: { maxTokens: 5, temperature: 0 },
      }),
    );
    const t = (r.output?.message?.content ?? []).map((b) => b.text ?? "").join("");
    return { answer: t.replace(/^\W+/, "").slice(0, 4).toUpperCase().replace(/[^A-Z]/g, "") };
  },
};

function decisionModel(slug: string): Model {
  return {
    label: `openrouter ${slug} (decisions)`,
    async call(h, u) {
      const state = gateState(h, u);
      const res = await fetch("https://openrouter.ai/api/alpha/decisions", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model: slug, state, questions: { action: QUESTION }, provider: { data_collection: "deny" } }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 160)}`);
      const d = (await res.json()) as { answers: Record<string, { type: string; choice?: string }>; usage?: { cost?: number } };
      const a = d.answers.action;
      return { answer: a?.type === "choice" ? String(a.choice).toUpperCase() : `?${a?.type}`, cost: d.usage?.cost };
    },
  };
}

const SLUGS = [
  "typesafe/jev-1.14",
  "microsoft/microsoft-decision-1.1",
  "google/gemini-decision-1",
  "liquid/d1.2-ultra",
  "baseten/groundhog-1",
  "baseten/bison-1",
  "cloudflare/clef-omni",
  "heygen/heygen-decision-1-turbo",
];
const runs = Number(process.argv[2] ?? 3);
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

console.log(`${CASES.length} cases × ${runs} runs (+1 warm-up), model only (no regex fast paths)\n`);
const rows: string[] = [];
for (const m of [novaMicro, ...SLUGS.map(decisionModel)]) {
  try {
    await m.call(CASES[0].history, CASES[0].utterance);
  } catch (e) {
    console.log(`${m.label}: unavailable (${(e as Error).message})`);
    continue;
  }
  const lat: number[] = [];
  let ok = 0, n = 0, cost = 0;
  const misses = new Map<string, number>();
  for (const c of CASES)
    for (let r = 0; r < runs; r++) {
      const t0 = Date.now();
      let answer = "ERR";
      try {
        const out = await m.call(c.history, c.utterance);
        answer = out.answer;
        cost += out.cost ?? 0;
      } catch (e) {
        answer = `ERR ${(e as Error).message.slice(0, 40)}`;
      }
      lat.push(Date.now() - t0);
      n++;
      if (answer === c.want) ok++;
      else misses.set(`${c.name} → ${answer}`, (misses.get(`${c.name} → ${answer}`) ?? 0) + 1);
    }
  const row = `| ${m.label} | ${pct(lat, 0.5)} ms | ${pct(lat, 0.9)} ms | ${ok}/${n} | ${[...misses].map(([k, v]) => `${k} ×${v}`).join("; ") || "none"} |`;
  rows.push(row);
  console.log(row + (cost ? ` (cost $${cost.toFixed(5)})` : ""));
}
console.log(`\n| Model | Median | p90 | Correct | Misses |\n|---|---|---|---|---|\n${rows.join("\n")}`);
