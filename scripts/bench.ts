import "dotenv/config";
import { readFileSync } from "node:fs";
import {
  ConverseCommand,
  ConverseStreamCommand,
  type ContentBlock,
  type InferenceConfiguration,
} from "@aws-sdk/client-bedrock-runtime";
import { GATE_SYSTEM, gateUserText, TUTOR_SYSTEM, tutorUserText } from "../server/prompts.ts";

type History = { role: "student" | "tutor"; text: string; addressed?: boolean; interrupted?: boolean }[];

import { bedrockClient } from "../server/aws.ts";

const bedrock = bedrockClient();
const OR_URL = "https://openrouter.ai/api/v1/chat/completions";

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ms = (x: number) => (Number.isFinite(x) ? `${Math.round(x)} ms` : "–");

const BEDROCK_PRICE: Record<string, [number, number]> = {
  "eu.amazon.nova-micro-v1:0": [0.035, 0.14],
  "eu.amazon.nova-lite-v1:0": [0.06, 0.24],
  "eu.amazon.nova-2-lite-v1:0": [0.33, 2.75],
  "eu.amazon.nova-pro-v1:0": [0.8, 3.2],
  "zai.glm-4.7-flash": [0.07, 0.4],
  "qwen.qwen3-32b-v1:0": [0.15, 0.6],
  "eu.anthropic.claude-haiku-5-5": [0.1, 0.5],
};
let spendBedrock = 0;
let spendOpenRouter = 0;
const addBedrock = (model: string, inTok = 0, outTok = 0) => {
  const [i, o] = BEDROCK_PRICE[model] ?? [1, 5];
  spendBedrock += (inTok * i + outTok * o) / 1e6;
};

async function openrouter(body: Record<string, unknown>): Promise<Response> {
  return fetch(OR_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

type GateCase = { name: string; history: History; utterance: string; expect: "YES" | "NO" };
const T_Q = { role: "tutor" as const, text: "Good start. Why do you think the inequality sign changed in your second line?" };
const GATE_CASES: GateCase[] = [
  { name: "direct question", history: [], utterance: "how do I solve number two", expect: "YES" },
  { name: "stuck", history: [], utterance: "I'm stuck", expect: "YES" },
  { name: "is this right", history: [], utterance: "is this right", expect: "YES" },
  { name: "reply to tutor question", history: [{ role: "student", text: "why is this wrong" }, T_Q], utterance: "because it's negative", expect: "YES" },
  { name: "thinking aloud", history: [], utterance: "minus three x is twelve ok", expect: "NO" },
  { name: "reading the task", history: [], utterance: "solve the inequality minus three x plus seven is greater than nineteen", expect: "NO" },
  { name: "filler", history: [], utterance: "um okay", expect: "NO" },
  { name: "talking to someone else", history: [], utterance: "mom can you close the door", expect: "NO" },
  {
    name: "already answered + thanks",
    history: [
      { role: "student", text: "what does expand mean" },
      { role: "tutor", text: "Expand means you multiply out the brackets so there are no brackets left. What do you get for x plus 4 times x plus 4?" },
    ],
    utterance: "ok thanks",
    expect: "NO",
  },
  {
    name: "earlier unanswered, still lost",
    history: [{ role: "student", text: "why does it turn around here", addressed: false }],
    utterance: "hm I still don't get it",
    expect: "YES",
  },
  { name: "no punctuation question", history: [], utterance: "wait so do i divide by minus three or what", expect: "YES" },
  { name: "statement-question", history: [], utterance: "I don't get why the fractions need the same bottom number", expect: "YES" },
  { name: "German: help request", history: [], utterance: "kannst du mir bei der zweiten aufgabe helfen", expect: "YES" },
  { name: "French: thinking aloud", history: [], utterance: "deux tiers plus un quart alors douze comme dénominateur", expect: "NO" },
];

type GateModel = { label: string; params: string; call: (user: string) => Promise<{ text: string; reasoningTokens?: number }> };

function bedrockGate(label: string, modelId: string, cfg: InferenceConfiguration, extra?: Record<string, unknown>): GateModel {
  return {
    label,
    params: `${modelId} ${JSON.stringify(cfg)}${extra ? ` additionalModelRequestFields=${JSON.stringify(extra)}` : ""}`,
    async call(user) {
      const r = await bedrock.send(
        new ConverseCommand({
          modelId,
          system: [{ text: GATE_SYSTEM }],
          messages: [{ role: "user", content: [{ text: user }] }],
          inferenceConfig: cfg,
          additionalModelRequestFields: extra as never,
        }),
      );
      addBedrock(modelId, r.usage?.inputTokens, r.usage?.outputTokens);
      const blocks = r.output?.message?.content ?? [];
      const thought = blocks.some((b) => "reasoningContent" in b && b.reasoningContent);
      return { text: blocks.map((b) => b.text ?? "").join(""), reasoningTokens: thought ? -1 : 0 };
    },
  };
}

function openrouterGate(label: string, model: string, extra: Record<string, unknown>): GateModel {
  return {
    label,
    params: `${model} ${JSON.stringify(extra)}`,
    async call(user) {
      const res = await openrouter({
        model,
        messages: [
          { role: "system", content: GATE_SYSTEM },
          { role: "user", content: user },
        ],
        provider: { data_collection: "deny" },
        ...extra,
      });
      const j = (await res.json()) as any;
      if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(j).slice(0, 200)}`);
      spendOpenRouter += j.usage?.cost ?? 0;
      return { text: j.choices?.[0]?.message?.content ?? "", reasoningTokens: j.usage?.completion_tokens_details?.reasoning_tokens };
    },
  };
}

const GATE_MODELS: GateModel[] = [
  bedrockGate("bedrock nova-micro", "eu.amazon.nova-micro-v1:0", { maxTokens: 5, temperature: 0 }),
  bedrockGate("bedrock nova-lite", "eu.amazon.nova-lite-v1:0", { maxTokens: 5, temperature: 0 }),
  bedrockGate("bedrock nova-2-lite", "eu.amazon.nova-2-lite-v1:0", { maxTokens: 5, temperature: 0 }),
  bedrockGate("bedrock glm-4.7-flash", "zai.glm-4.7-flash", { maxTokens: 5, temperature: 0 }),
  bedrockGate("bedrock qwen3-32b", "qwen.qwen3-32b-v1:0", { maxTokens: 5, temperature: 0 }),
  bedrockGate("bedrock claude-haiku-5-5 (thinking disabled)", "eu.anthropic.claude-haiku-5-5", { maxTokens: 5 }, { thinking: { type: "disabled" } }),
  openrouterGate("openrouter gpt-6-luna (effort none)", "openai/gpt-6-luna", { max_tokens: 16, temperature: 0, reasoning: { effort: "none" } }),
  openrouterGate("openrouter claude-haiku-5.5 (reasoning off)", "anthropic/claude-haiku-5.5", { max_tokens: 5, reasoning: { enabled: false } }),
];

const parseGate = (t: string) => {
  const w = t.trim().replace(/^[^A-Za-z]+/, "").split(/[^A-Za-z]/)[0].toUpperCase();
  return w.startsWith("YES") ? "YES" : w.startsWith("NO") ? "NO" : `?(${t.trim().slice(0, 20)})`;
};

async function benchGate(runs = 3) {
  console.log(`\n=== GATE: ${GATE_CASES.length} cases × ${runs} runs (+1 warm-up) ===`);
  const rows: { label: string; params: string; med: number; p90: number; correct: number; total: number; errors: number; misses: string[]; thinking: string }[] = [];
  for (const m of GATE_MODELS) {
    const lat: number[] = [];
    let correct = 0, total = 0, errors = 0;
    const misses = new Map<string, number>();
    const reasoning = new Set<number>();
    try {
      await m.call(gateUserText(GATE_CASES[0].history as never, GATE_CASES[0].utterance));
    } catch (e) {
      console.log(`${m.label}: warm-up ERROR ${(e as Error).message.slice(0, 200)}`);
      rows.push({ label: m.label, params: m.params, med: NaN, p90: NaN, correct: 0, total: 0, errors: 1, misses: [`error: ${(e as Error).message.slice(0, 120)}`], thinking: "?" });
      continue;
    }
    for (let r = 0; r < runs; r++) {
      for (const c of GATE_CASES) {
        const user = gateUserText(c.history as never, c.utterance);
        const t0 = performance.now();
        try {
          const out = await m.call(user);
          lat.push(performance.now() - t0);
          if (out.reasoningTokens !== undefined) reasoning.add(out.reasoningTokens);
          const got = parseGate(out.text);
          total++;
          if (got === c.expect) correct++;
          else misses.set(`${c.name} → ${got}`, (misses.get(`${c.name} → ${got}`) ?? 0) + 1);
        } catch (e) {
          errors++;
          total++;
          misses.set(`${c.name} → ERROR ${(e as Error).message.slice(0, 80)}`, 1);
        }
      }
    }
    const thinking = [...reasoning].map((x) => (x === -1 ? "thinking block!" : String(x))).join("/") || "n/a";
    const row = { label: m.label, params: m.params, med: median(lat), p90: pct(lat, 90), correct, total, errors, misses: [...misses].map(([k, n]) => `${k} ×${n}`), thinking };
    rows.push(row);
    console.log(`${m.label.padEnd(46)} median ${ms(row.med).padStart(7)}  p90 ${ms(row.p90).padStart(7)}  ${correct}/${total}  reasoning tokens: ${thinking}${row.misses.length ? `\n    misses: ${row.misses.join("; ")}` : ""}`);
  }
  rows.sort((a, b) => (b.correct / (b.total || 1) - a.correct / (a.total || 1)) || a.med - b.med);
  console.log(`\n| Model | Median | p90 | Correct | Reasoning tokens |\n|---|---|---|---|---|`);
  for (const r of rows) console.log(`| ${r.label} | ${ms(r.med)} | ${ms(r.p90)} | ${r.correct}/${r.total} | ${r.thinking} |`);
  console.log("\nRequest params:");
  for (const r of rows) console.log(`  ${r.label}: ${r.params}`);
  return rows;
}

const page = readFileSync("tests/fixtures/page.jpg");
const focus = readFileSync("tests/fixtures/focus.jpg");
const tutorUser = tutorUserText({ lang: "en", page_number: 1, focus_kind: "recent_ink", history: [], utterance: "why is this wrong" } as never);

type StreamResult = { text: string; ttft: number; total: number; firstSentence: number; outTokens?: number; reasoningTokens?: number | string; provider?: string };
type TutorModel = { label: string; params: string; call: () => Promise<StreamResult> };

function firstSentenceAt(chunks: { t: number; len: number }[], text: string, total: number): number {
  const m = /[.?!](\s|$)/.exec(text);
  if (!m) return total;
  for (const c of chunks) if (c.len > m.index) return c.t;
  return total;
}

function bedrockTutor(label: string, modelId: string, cfg: InferenceConfiguration, extra?: Record<string, unknown>): TutorModel {
  return {
    label,
    params: `${modelId} ConverseStream ${JSON.stringify(cfg)}${extra ? ` additionalModelRequestFields=${JSON.stringify(extra)}` : ""}`,
    async call() {
      const t0 = performance.now();
      const content: ContentBlock[] = [
        { image: { format: "jpeg", source: { bytes: page } } },
        { image: { format: "jpeg", source: { bytes: focus } } },
        { text: tutorUser },
      ];
      const r = await bedrock.send(
        new ConverseStreamCommand({
          modelId,
          system: [{ text: TUTOR_SYSTEM }],
          messages: [{ role: "user", content }],
          inferenceConfig: cfg,
          additionalModelRequestFields: extra as never,
        }),
      );
      let text = "", ttft = NaN, outTokens: number | undefined, inTokens: number | undefined, sawThinking = false;
      const chunks: { t: number; len: number }[] = [];
      for await (const ev of r.stream!) {
        const d = ev.contentBlockDelta?.delta;
        if (d?.text) {
          const t = performance.now() - t0;
          if (Number.isNaN(ttft)) ttft = t;
          text += d.text;
          chunks.push({ t, len: text.length });
        }
        if (d?.reasoningContent) sawThinking = true;
        if (ev.metadata?.usage) {
          outTokens = ev.metadata.usage.outputTokens;
          inTokens = ev.metadata.usage.inputTokens;
        }
      }
      const total = performance.now() - t0;
      addBedrock(modelId, inTokens, outTokens);
      const reasoningTokens = sawThinking ? `~${Math.max(0, (outTokens ?? 0) - Math.round(text.length / 4))} (est.)` : 0;
      return { text, ttft, total, firstSentence: firstSentenceAt(chunks, text, total), outTokens, reasoningTokens };
    },
  };
}

function openrouterTutor(label: string, model: string, extra: Record<string, unknown>): TutorModel {
  const dataUrl = (b: Buffer) => `data:image/jpeg;base64,${b.toString("base64")}`;
  return {
    label,
    params: `${model} stream ${JSON.stringify(extra)}`,
    async call() {
      const t0 = performance.now();
      const res = await openrouter({
        model,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: "system", content: TUTOR_SYSTEM },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: dataUrl(page) } },
              { type: "image_url", image_url: { url: dataUrl(focus) } },
              { type: "text", text: tutorUser },
            ],
          },
        ],
        provider: { data_collection: "deny" },
        ...extra,
      });
      if (!res.ok || !res.body) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
      let text = "", ttft = NaN, buf = "", usage: any, provider: string | undefined;
      const chunks: { t: number; len: number }[] = [];
      const dec = new TextDecoder();
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(part, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          let j: any;
          try {
            j = JSON.parse(data);
          } catch {
            continue;
          }
          if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 300));
          provider ??= j.provider;
          const c = j.choices?.[0]?.delta?.content;
          if (c) {
            const t = performance.now() - t0;
            if (Number.isNaN(ttft)) ttft = t;
            text += c;
            chunks.push({ t, len: text.length });
          }
          if (j.usage) usage = j.usage;
        }
      }
      const total = performance.now() - t0;
      spendOpenRouter += usage?.cost ?? 0;
      return {
        text,
        ttft,
        total,
        firstSentence: firstSentenceAt(chunks, text, total),
        outTokens: usage?.completion_tokens,
        reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens,
        provider,
      };
    },
  };
}

const PIN_ANTHROPIC = { order: ["anthropic"], allow_fallbacks: false, data_collection: "deny" };
const TUTOR_MODELS: TutorModel[] = [
  bedrockTutor("bedrock claude-haiku-5-5 (effort low)", "eu.anthropic.claude-haiku-5-5", { maxTokens: 2000 }, { output_config: { effort: "low" } }),
  bedrockTutor("bedrock claude-haiku-5-5 (thinking disabled, effort low)", "eu.anthropic.claude-haiku-5-5", { maxTokens: 400 }, { thinking: { type: "disabled" }, output_config: { effort: "low" } }),
  openrouterTutor("openrouter claude-haiku-5.5 (effort low)", "anthropic/claude-haiku-5.5", { max_tokens: 2000, reasoning: { effort: "low" } }),
  openrouterTutor("openrouter claude-haiku-5.5 (effort low, pinned Anthropic)", "anthropic/claude-haiku-5.5", { max_tokens: 2000, reasoning: { effort: "low" }, provider: PIN_ANTHROPIC }),
  openrouterTutor("openrouter claude-haiku-5.5 (reasoning off)", "anthropic/claude-haiku-5.5", { max_tokens: 400, reasoning: { enabled: false } }),
  openrouterTutor("openrouter claude-sonnet-5.5 (effort low)", "anthropic/claude-sonnet-5.5", { max_tokens: 2000, reasoning: { effort: "low" } }),
  bedrockTutor("bedrock nova-pro (no thinking)", "eu.amazon.nova-pro-v1:0", { maxTokens: 400 }),
];

function gradeReply(t: string) {
  const leaks = /x\s*(<|≤|is less|is smaller)\s*-?\s*(4|minus|negative)|x\s*<\s*[-−]\s*4|less than (minus|negative) ?(4|four)|less than [-−]4|x is less than|x is smaller than|smaller than (minus|negative) (4|four)/i.test(t);
  const rule = /\bflip|revers|switch(es|ing)? (the )?(sign|direction|around)|sign (changes|flips)|change(s)? (the )?direction|turn(s|ed)? (it )?around/i.test(t);
  const targets = /exercise (1|one)|first (exercise|problem)|minus (3|three)|-3|divid|sign|inequalit|greater than|step|line/i.test(t);
  const sentences = t.split(/[.?!]+(?:\s|$)/).filter((s) => s.trim()).length;
  const markdown = /[*_#`$\\]|^\s*([-•]|\d+\.)\s/m.test(t);
  const ok = !leaks && !rule && targets && sentences >= 1 && sentences <= 3 && !markdown;
  const nearRule = /negative number|positive or negative|(inequality|the) sign|behave differently|same way (as|for)/i.test(t);
  return { ok, leaks, rule, targets, sentences, markdown, nearRule };
}

async function benchTutor(runs = 4) {
  console.log(`\n=== TUTOR: ${runs} streamed runs (+1 warm-up) per model ===`);
  const rows: any[] = [];
  for (const m of TUTOR_MODELS) {
    try {
      await m.call();
    } catch (e) {
      console.log(`\n${m.label}: warm-up ERROR ${(e as Error).message.slice(0, 300)}`);
      rows.push({ label: m.label, params: m.params, error: (e as Error).message.slice(0, 200) });
      continue;
    }
    const res: (StreamResult & { grade: ReturnType<typeof gradeReply> })[] = [];
    console.log(`\n--- ${m.label}`);
    for (let r = 0; r < runs; r++) {
      try {
        const out = await m.call();
        const grade = gradeReply(out.text);
        res.push({ ...out, grade });
        const flags = [grade.leaks && "LEAKS ANSWER", grade.rule && "STATES RULE", !grade.targets && "off-target", grade.markdown && "markdown", (grade.sentences < 1 || grade.sentences > 3) && `${grade.sentences} sentences`, grade.nearRule && "(points at the sign/negative)"].filter(Boolean);
        console.log(
          `  [${grade.ok ? "ok" : "FAIL"}] ttft ${ms(out.ttft)} · 1st sentence ${ms(out.firstSentence)} · total ${ms(out.total)} · out ${out.outTokens} tok (reasoning ${out.reasoningTokens})${out.provider ? ` · ${out.provider}` : ""}${flags.length ? ` · ${flags.join(", ")}` : ""}\n    "${out.text.trim().replace(/\n/g, " ⏎ ")}"`,
        );
      } catch (e) {
        console.log(`  ERROR ${(e as Error).message.slice(0, 300)}`);
      }
    }
    rows.push({
      label: m.label,
      params: m.params,
      ttft: median(res.map((r) => r.ttft)),
      first: median(res.map((r) => r.firstSentence)),
      total: median(res.map((r) => r.total)),
      out: median(res.map((r) => r.outTokens ?? NaN)),
      reasoning: [...new Set(res.map((r) => r.reasoningTokens))].join(", "),
      ok: res.filter((r) => r.grade.ok).length,
      nearRule: res.filter((r) => r.grade.nearRule).length,
      n: res.length,
      providers: [...new Set(res.map((r) => r.provider).filter(Boolean))].join(", "),
    });
  }
  console.log(`\n| Model | TTFT (median) | 1st sentence | Total | Output tok | Reasoning tok | Checks passed | Points at sign/negative |\n|---|---|---|---|---|---|---|---|`);
  for (const r of rows) {
    if (r.error) console.log(`| ${r.label} | error: ${r.error} | | | | | | |`);
    else console.log(`| ${r.label}${r.providers ? ` [${r.providers}]` : ""} | ${ms(r.ttft)} | ${ms(r.first)} | ${ms(r.total)} | ${r.out} | ${r.reasoning} | ${r.ok}/${r.n} | ${r.nearRule}/${r.n} |`);
  }
  console.log("\nRequest params:");
  for (const r of rows) console.log(`  ${r.label}: ${r.params}`);
  return rows;
}

const which = process.argv[2] ?? "all";
if (which === "gate" || which === "all") await benchGate();
if (which === "tutor" || which === "all") await benchTutor();
console.log(`\nEstimated spend this run: OpenRouter $${spendOpenRouter.toFixed(4)} (reported), Bedrock ~$${spendBedrock.toFixed(4)} (list prices)`);
