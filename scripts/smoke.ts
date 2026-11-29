import "dotenv/config";
import { readFileSync } from "node:fs";
import { SynthesizeSpeechCommand } from "@aws-sdk/client-polly";
import type { HistoryEntry, ListenServerMessage, TurnContext } from "../shared/schema.ts";
import { pollyClient } from "../server/aws.ts";

const BASE = (process.env.SMOKE_URL ?? "http://localhost:8787").replace(/^http/, "ws");
const rounds = Number(process.argv[2] ?? 1);
const ctx = (history: HistoryEntry[]): TurnContext => ({
  lang: "en",
  voice: process.env.SMOKE_VOICE ?? "Ruth:generative",
  history,
  page_image: readFileSync("tests/fixtures/page.jpg").toString("base64"),
  focus_image: readFileSync("tests/fixtures/focus.jpg").toString("base64"),
  focus_kind: "recent_ink",
  page_number: 1,
});

async function speech(text: string): Promise<Uint8Array> {
  const r = await pollyClient().send(new SynthesizeSpeechCommand({ Text: text, VoiceId: "Justin", Engine: "neural", OutputFormat: "pcm", SampleRate: "16000" }));
  return r.AudioStream!.transformToByteArray();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let turnNo = 0;

async function say(ws: WebSocket, inbox: ListenServerMessage[], pcm: Uint8Array, history: HistoryEntry[]) {
  const turn = ++turnNo;
  ws.send(JSON.stringify({ type: "start", turn, lang: "en" }));
  const FRAME = 1024;
  for (let i = 0; i < pcm.length; i += FRAME) {
    ws.send(pcm.slice(i, i + FRAME));
    await sleep(32);
  }
  for (let i = 0; i < 20; i++) {
    ws.send(new Uint8Array(FRAME));
    await sleep(32);
  }
  const t0 = Date.now();
  ws.send(JSON.stringify({ type: "end", turn, context: ctx(history) }));
  const seen: Record<string, number> = {};
  const deadline = t0 + 40_000;
  for (;;) {
    const e = inbox.find((m) => m.turn === turn && !(m as { _seen?: boolean })._seen);
    if (!e) {
      if (closed) throw new Error("the server closed the socket");
      if (Date.now() > deadline) throw new Error(`no "done" for turn ${turn} within 40 s`);
      await sleep(5);
      continue;
    }
    (e as { _seen?: boolean })._seen = true;
    seen[e.type] ??= Date.now() - t0;
    if (e.type === "transcript") console.log(`  heard:     "${e.text}"  (${seen.transcript} ms)`);
    if (e.type === "gate") console.log(`  decision:  ${e.respond ? "YES" : "no"} (${e.source}${e.use ? `, ${e.use.model} ${e.use.ms} ms` : ""})`);
    if (e.type === "ack") console.log(`  ack:       "${e.text}"  (${seen.ack} ms)`);
    if (e.type === "sentence") console.log(`  sentence ${e.seq}: "${e.text}"  (${Date.now() - t0} ms)`);
    if (e.type === "audio" && e.seq === 0) console.log(`  first audio (${seen.audio} ms, Polly ${e.use.ms} ms)`);
    if (e.type === "error") console.log(`  ERROR ${e.message}`);
    if (e.type === "done") {
      console.log(`  done ${e.total_ms} ms`, e.marks);
      const mine = inbox.filter((m) => m.turn === turn);
      const sentences = mine.filter((m) => m.type === "sentence").length;
      const audio = mine.filter((m) => m.type === "audio").length;
      const errors = mine.filter((m) => m.type === "error").map((m) => (m as { message: string }).message);
      const transcript = (mine.find((m) => m.type === "transcript") as { text: string } | undefined)?.text ?? "";
      const gate = mine.find((m) => m.type === "gate") as { respond: boolean } | undefined;
      return { reply: mine.filter((m) => m.type === "sentence").map((m) => (m as { text: string }).text).join(" "), marks: e.marks ?? {}, seen, sentences, audio, errors, transcript, decided: gate?.respond };
    }
  }
}

const ws = new WebSocket(`${BASE}/api/listen`);
ws.binaryType = "arraybuffer";
const inbox: ListenServerMessage[] = [];
let closed = false;
ws.onclose = () => (closed = true);
ws.onmessage = (m) => {
  const e = JSON.parse(String(m.data)) as ListenServerMessage;
  if (e.type !== "partial") inbox.push(e);
};
await new Promise<void>((resolve, reject) => {
  ws.onopen = () => resolve();
  ws.onerror = () => reject(new Error(`cannot connect to ${BASE}/api/listen (is the server running?)`));
});

const mutter = await speech("Okay, so minus three x plus seven is greater than nineteen.");
const question = await speech("Hmm, why is this wrong?");
const timings: Record<string, number[]> = {};
let failures = 0;
for (let r = 0; r < rounds; r++) {
  console.log(`\n=== round ${r + 1} ===`);
  console.log("turn 1 (thinking aloud, expect no reply)");
  const a = await say(ws, inbox, mutter, []);
  const aProblems = [
    !a.transcript && "nothing was transcribed",
    a.decided !== false && "no explicit NO from the decision model",
    a.reply && "replied to thinking aloud",
    a.errors.length && `errors: ${a.errors.join("; ")}`,
  ].filter(Boolean);
  if (aProblems.length) {
    failures++;
    console.log(`  ✗ ${aProblems.join(", ")}`);
  }
  console.log("turn 2 (a question, expect a hint)");
  const history: HistoryEntry[] = [{ role: "student", text: "Okay, so minus three x plus seven is greater than nineteen.", addressed: false }];
  const b = await say(ws, inbox, question, history);
  const leak = /x\s*<\s*-\s*4|less than (minus|negative) ?4|less than (minus|negative) four/i.test(b.reply);
  const problems = [
    !b.transcript && "nothing was transcribed",
    b.decided !== true && "the decision model did not say YES",
    !b.reply && "no reply",
    leak && "the reply gives the answer away",
    b.audio !== b.sentences && `${b.audio} audio clips for ${b.sentences} sentences`,
    b.errors.length && `errors: ${b.errors.join("; ")}`,
  ].filter(Boolean);
  if (problems.length) {
    failures++;
    console.log(`  ✗ ${problems.join(", ")}`);
  }
  for (const [k, v] of Object.entries({ ...b.marks, ...Object.fromEntries(Object.entries(b.seen).map(([k, v]) => [`recv_${k}`, v])) })) (timings[k] ??= []).push(v);
}
ws.close();

const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
console.log("\nmedian ms after end of speech (question turn):");
for (const k of ["transcript", "ack", "first_sentence", "first_audio", "recv_audio", "recv_done"]) if (timings[k]) console.log(`  ${k.padEnd(15)} ${median(timings[k])}`);
console.log(failures ? `\n✗ ${failures} problem(s)` : "\n✓ all turns as expected");
process.exit(failures ? 1 : 0);
