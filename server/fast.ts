import type { Lang } from "../shared/schema.ts";
import { synthesize } from "./polly.ts";

const FILLER = /^(um+|uh+|hm+|mhm|ok(ay)?|ja|yes|no|nein|so|also|alors|euh|ah+|oh+)[.!?]?$/i;

export function isObviousNoise(utterance: string, tutorSpokeLast: boolean): boolean {
  const u = utterance.trim();
  return u.length < 2 || (FILLER.test(u) && !tutorSpokeLast);
}

const STOP_COMMANDS =
  "stop|stopp|stop it|halt|quiet|be quiet|be silent|silence|shut up|hush|shush|enough|that'?s enough|never ?mind|forget it|don'?t talk|do not talk|no talking|" +
  "hör auf|halt stopp|sei (mal )?(still|ruhig)|ruhe|genug|lass gut sein|vergiss es|" +
  "arrête|tais-toi|taisez-vous|ça suffit|laisse tomber";
const STOP_RE = new RegExp(`^((please|okay|ok|hey) )?(${STOP_COMMANDS})( (please|now|talking|it))?[.!]*$`, "i");
const STOP_LEAD = new RegExp(`^((please|okay|ok|hey),? )?(${STOP_COMMANDS})( (please|now|talking|it|bitte|jetzt|maintenant|s.il te pla[iî]t))?\\s*([.,!;:…—–]|$)`, "i");
export function stopIntent(utterance: string): boolean {
  const u = utterance.trim();
  return STOP_RE.test(u) || STOP_LEAD.test(u);
}

const STOPPISH = /\b(stop|stopp|don'?t talk|never ?mind|quiet|silent|shush|hush|shut up|enough|let me (do|try)|on my own|by myself|alone|got it|forget it|hör auf|still|ruhig|lass mich|allein|genug|arrête|tais|suffit|laisse-moi|tout seul|toute seule)\b/i;
export const stoppish = (utterance: string) => STOPPISH.test(utterance);

const DIRECT: RegExp[] = [
  /\b((can|could|would) you (please )?(help|check|explain|look)|help me|i('?m| am) (so )?(stuck|lost|confused)|i (still )?(don'?t|do not) (get|understand)|give me a hint|what'?s wrong|is (this|that|it|my \w+) (right|correct|wrong|ok(ay)?)|am i (right|wrong|doing (this|it) right))\b/i,
  /\b((kannst|könntest) du (mir )?(bitte )?(helfen|erklären|das erklären|nachschauen)|hilf mir|ich (verstehe?|kapiere?|check(e)?) (das|es)? ?nicht|ich komme? nicht weiter|(stimmt|passt) (das|es) so|ist (das|es) (so )?(richtig|falsch)|gib mir einen tipp)\b/i,
  /\b((tu peux|pourrais-tu) m'aider|aide-moi|je (ne )?comprends pas|je suis (bloquée?|perdue?)|c'est (juste|bon|faux)|est-ce que c'est (juste|bon|faux)|donne-moi un indice)\b/i,
];
const WHY = /\b(why|how come|warum|wieso|weshalb|pourquoi)\b/i;

export function strongIntent(utterance: string): boolean {
  const u = utterance.trim();
  if (stoppish(u)) return false;
  const words = u.split(/\s+/).filter(Boolean).length;
  if (words < 2 || words > 16) return false;
  return DIRECT.some((re) => re.test(u)) || (WHY.test(u) && /\?\s*$/.test(u));
}

const QUESTIONISH = /\?|\b(why|how|what|which|help|stuck|confused|don'?t (get|understand)|no idea|check|right|correct|wrong|hint|explain|warum|wieso|wie|was|hilfe|verstehe|stimmt|richtig|falsch|erkl[äa]r|pourquoi|comment|aide|comprends|juste|faux)\b/i;
export function likelyForTutor(utterance: string): boolean {
  if (process.env.SPECULATE === "0" || stoppish(utterance)) return false;
  return strongIntent(utterance) || QUESTIONISH.test(utterance);
}

export const ACK_PHRASES: Record<Lang, string[]> = {
  en: [
    "Let me take a look.",
    "Give me a moment.",
    "I'll look into it.",
    "Let me check.",
    "One moment, please.",
    "Just a second.",
  ],
  de: [
    "Ich schaue mal nach.",
    "Gib mir kurz Zeit.",
    "Ich sehe es mir an.",
    "Ich prüfe das kurz.",
    "Einen Moment bitte.",
    "Eine Sekunde bitte.",
  ],
  fr: [
    "Je regarde ça.",
    "Laisse-moi un instant.",
    "Je vais voir.",
    "Je vérifie ça.",
    "Un instant, s'il te plaît.",
    "Juste une seconde.",
  ],
};

export interface AckClip {
  text: string;
  mime: string;
  data: string;
}

const cache = new Map<string, Promise<AckClip>>();
const nextIndex = new Map<string, number>();
const acksOn = () => process.env.ACK !== "0";

function clip(lang: Lang, voice: string | undefined, text: string): Promise<AckClip> {
  const key = `${lang}|${voice}|${text}`;
  let p = cache.get(key);
  if (!p) {
    p = synthesize(text, lang, voice).then(({ audio }) => ({ text, mime: "audio/mpeg", data: audio }));
    p.catch((e) => {
      console.warn(`[ack] ${(e as Error).message}`);
      cache.delete(key);
    });
    cache.set(key, p);
  }
  return p;
}

export function warmAcks(lang: Lang, voice: string | undefined): Promise<unknown> {
  if (!acksOn()) return Promise.resolve();
  return Promise.allSettled(ACK_PHRASES[lang].map((t) => clip(lang, voice, t)));
}

export async function nextAck(lang: Lang, voice: string | undefined): Promise<AckClip | null> {
  if (!acksOn()) return null;
  const key = `${lang}|${voice}`;
  const phrases = ACK_PHRASES[lang];
  const index = nextIndex.get(key) ?? 0;
  nextIndex.set(key, (index + 1) % phrases.length);
  const selected = clip(lang, voice, phrases[index]);
  void warmAcks(lang, voice);
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    selected.catch(() => null),
    new Promise<null>((r) => (timer = setTimeout(() => r(null), 1500))),
  ]).finally(() => clearTimeout(timer));
}

export class SentenceSplitter {
  private buf = "";
  constructor(private minLength = 15) {}

  push(delta: string): string[] {
    this.buf += delta;
    const out: string[] = [];
    const re = /[.!?…]["'”)]*\s+/g;
    let start = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      const s = this.buf.slice(start, end).trim();
      if (s.length >= this.minLength) {
        out.push(s);
        start = end;
      }
    }
    this.buf = this.buf.slice(start);
    return out;
  }

  flush(): string[] {
    const s = this.buf.trim();
    this.buf = "";
    return s ? [s] : [];
  }
}
