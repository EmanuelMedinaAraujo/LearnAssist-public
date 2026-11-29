import { DescribeVoicesCommand, SynthesizeSpeechCommand, type Engine } from "@aws-sdk/client-polly";
import { DEFAULT_VOICE, type Lang, type ModelUse, type VoiceOption } from "../shared/schema.ts";
import { pollyClient } from "./aws.ts";

const LANGS: Lang[] = ["en", "de", "fr"];
let voices: Promise<VoiceOption[]> | undefined;

export function listVoices(): Promise<VoiceOption[]> {
  voices ??= (async () => {
    const out: VoiceOption[] = [];
    for (const engine of ["generative", "neural"] as const) {
      const r = await pollyClient().send(new DescribeVoicesCommand({ Engine: engine }));
      for (const v of r.Voices ?? []) {
        const lang = v.LanguageCode?.slice(0, 2) as Lang;
        if (!v.Id || !v.LanguageCode || !LANGS.includes(lang)) continue;
        out.push({ id: `${v.Id}:${engine}`, name: v.Name ?? v.Id, lang, locale: v.LanguageCode, engine, gender: v.Gender ?? "" });
      }
    }
    return out.sort((a, b) => a.locale.localeCompare(b.locale) || a.name.localeCompare(b.name) || a.engine.localeCompare(b.engine));
  })().catch((e) => {
    voices = undefined;
    throw e;
  });
  return voices;
}

function parseVoice(voice: string | undefined, lang: Lang): { id: string; engine: Engine } {
  const [id, engine] = (voice || DEFAULT_VOICE[lang]).split(":");
  return { id, engine: engine === "neural" ? "neural" : "generative" };
}

export async function synthesize(text: string, lang: Lang, voice?: string, signal?: AbortSignal): Promise<{ audio: string; use: ModelUse }> {
  const t0 = Date.now();
  const v = parseVoice(voice, lang);
  const r = await pollyClient().send(new SynthesizeSpeechCommand({ Text: forSpeech(text, lang), VoiceId: v.id as never, Engine: v.engine, OutputFormat: "mp3", TextType: "text" }), { abortSignal: signal });
  const bytes = await r.AudioStream!.transformToByteArray();
  return { audio: Buffer.from(bytes).toString("base64"), use: { role: "tts", model: `polly ${v.id} (${v.engine})`, ms: Date.now() - t0 } };
}

const WORDS: Record<Lang, Record<string, string>> = {
  en: { "!=": "is not equal to", ">=": "is greater than or equal to", "<=": "is less than or equal to", ">": "is greater than", "<": "is less than", "=": "equals", "-": "minus", "+": "plus", "*": "times", "/": "divided by", "^": "to the power of" },
  de: { "!=": "ist ungleich", ">=": "ist größer oder gleich", "<=": "ist kleiner oder gleich", ">": "ist größer als", "<": "ist kleiner als", "=": "gleich", "-": "minus", "+": "plus", "*": "mal", "/": "geteilt durch", "^": "hoch" },
  fr: { "!=": "est différent de", ">=": "est supérieur ou égal à", "<=": "est inférieur ou égal à", ">": "est supérieur à", "<": "est inférieur à", "=": "égale", "-": "moins", "+": "plus", "*": "fois", "/": "divisé par", "^": "puissance" },
};

export function forSpeech(text: string, lang: Lang = "en"): string {
  const w = WORDS[lang];
  const L = "(?:\\d|\\)|(?<![\\p{L}])\\p{L})";
  const R = "(?:\\d|\\(|\\p{L}(?![\\p{L}]))";
  const binary = new RegExp(`(?<=${L})\\s*([-+*/])\\s*(?=${R}|-)`, "gu");
  return text
    .replace(/\*\*|__|`|^#+\s*/gm, "")
    .replace(/[≥≤≠−×÷·]/g, (c) => ({ "≥": ">=", "≤": "<=", "≠": "!=", "−": "-", "×": "*", "÷": "/", "·": "*" })[c]!)
    .replace(/\s*(!=|>=|<=|[<>=^])\s*/g, (_m, op: string) => ` ${w[op]} `)
    .replace(binary, (_m, op: string) => ` ${w[op]} `)
    .replace(/(?<=\d)[yh](?![\p{L}\d])/gu, (v) => (lang === "en" ? ` ${v.toUpperCase()}` : v))
    .replace(/(^|[\s(])-(?=\s*(?:\d|\(|\p{L}(?![\p{L}])|\p{L}\d))/gu, (_m, pre: string) => `${pre}${w["-"]} `)
    .replace(/\s+/g, " ")
    .trim();
}
