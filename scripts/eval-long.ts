import "dotenv/config";
import { readFileSync } from "node:fs";
import type { FocusKind, HistoryEntry, Lang, LongTaskFocus } from "../shared/schema.ts";
import { renderLongReply } from "../server/long-replies.ts";
import { lengthCheck, longTutor } from "../server/models/long.ts";
import { tutorUserText } from "../server/prompts.ts";

const DIR = "tests/fixtures/long";
const withTutor = process.argv.includes("--tutor");
const cases = JSON.parse(readFileSync(`${DIR}/cases.json`, "utf8")) as {
  id: string;
  split: string;
  page: string;
  lang: Lang;
  utterance: string;
  history: HistoryEntry[];
  long: boolean;
  focus?: FocusKind;
  position?: LongTaskFocus;
}[];

let right = 0;
const times: number[] = [];
let clean = 0;
let tutored = 0;
for (const c of cases) {
  const image = readFileSync(`${DIR}/${c.page}`).toString("base64");
  const check = await lengthCheck(c.history, c.utterance, image, AbortSignal.timeout(15_000), c.focus ?? "none", c.position);
  if (check.long === c.long) right++;
  if (check.use) times.push(check.use.ms);
  console.log(`${check.long === c.long ? "ok  " : "MISS"} ${c.split.padEnd(8)} ${c.id.padEnd(18)} expected ${c.long ? "long" : "other"}, got ${check.long ? "long" : "other"} (${check.use ? `${check.use.ms} ms` : "local scope check"})`);
  if (!withTutor || !c.long) continue;
  tutored++;
  const r = await longTutor(
    [
      { type: "image", data: image },
      { type: "text", text: tutorUserText({ lang: c.lang, page_number: 1, focus_kind: "none", history: c.history, utterance: c.utterance }) },
    ],
    AbortSignal.timeout(60_000),
  );
  const said = renderLongReply(r.selection, c.lang);
  if (said) clean++;
  console.log(`     tutor ${r.use.ms} ms, ${r.use.tokens?.output ?? "?"} output tokens, selection ${JSON.stringify(r.selection)}: ${said ? JSON.stringify(said) : "HAIKU FALLBACK"}`);
}
times.sort((a, b) => a - b);
console.log(`\nlength check ${right}/${cases.length}, median ${times[times.length >> 1]} ms, max ${times.at(-1)} ms`);
if (withTutor) console.log(`long-task tutor: ${clean}/${tutored} replies selected a supported reply`);
