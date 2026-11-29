import type { HistoryEntry, PageLine, TurnRequest } from "../shared/schema.ts";

const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const EXERCISE_NUMBER = `(\\d+|${NUMBER_WORDS.join("|")})\\b(?![.,]\\d)`;
const NAMED_EXERCISE = new RegExp(`\\b(?:exercise|task|problem|question|number|aufgabe|nummer|exercice|problème|numéro)\\s+${EXERCISE_NUMBER}`, "gi");
const ON_EXERCISE = new RegExp(`^on\\s+${EXERCISE_NUMBER}(?=\\s*(?:[.!?,]|$))`, "i");
const SPOKEN_EXERCISE_TWO = /\b(?:what|how) about (?:exercise|task|problem|question|number),?\s+too[.?!]?\s*$/i;
const EXERCISE_CORRECTION = new RegExp(`\\bi meant\\s+${EXERCISE_NUMBER}(?=\\s*(?:[.!?,]|$))`, "i");
const HEADING = /^\s*(?:\((\d+)\)|(\d+)[.)])\s+\S/;
const HEADING_ALIGNMENT = 35;

function exerciseNumber(value: string | undefined): number | undefined {
  if (!value) return;
  const number = Number(value);
  if (Number.isSafeInteger(number)) return number;
  const word = NUMBER_WORDS.indexOf(value.toLowerCase());
  if (word >= 0) return word + 1;
}

function namedExercise(text: string): number | undefined {
  const references = [...text.matchAll(NAMED_EXERCISE)];
  const numbers = new Set(references.map((match) => exerciseNumber(match[1])));
  if (numbers.size === 1) return numbers.values().next().value;
  if (!numbers.size) return exerciseNumber(ON_EXERCISE.exec(text.trim())?.[1]);
}

function continuingExercise(history: HistoryEntry[]): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    if (entry.role !== "student" || entry.addressed === false) continue;
    if (namedExercise(entry.text) !== undefined || SPOKEN_EXERCISE_TWO.test(entry.text)) return true;
    if (!EXERCISE_CORRECTION.test(entry.text)) return false;
  }
  return false;
}

export function exerciseReference(utterance: string, history: HistoryEntry[] = []): number | undefined {
  const correction = EXERCISE_CORRECTION.exec(utterance);
  const corrected = correction && continuingExercise(history) ? exerciseNumber(correction[1]) : undefined;
  const spoken = SPOKEN_EXERCISE_TWO.test(utterance) ? 2 : undefined;
  return namedExercise(utterance) ?? corrected ?? spoken;
}

export function scopeExercise({ lines, utterance, history }: Pick<TurnRequest, "lines" | "utterance" | "history">, reply = ""): { number: number; lines: PageLine[] } | undefined {
  if (!lines?.length) return;
  const number = exerciseReference(utterance, history) ?? namedExercise(reply);
  if (number === undefined) return;

  const headings = lines.flatMap((line) => {
    const match = line.kind === "printed" && line.text?.match(HEADING);
    return match ? [{ line, number: Number(match[1] ?? match[2]) }] : [];
  }).sort((a, b) => a.line.box[1] - b.line.box[1]);
  if (headings.length < 2 || headings.some(({ line, number }, i) =>
    Math.abs(line.box[0] - headings[0].line.box[0]) > HEADING_ALIGNMENT ||
    (i > 0 && (number <= headings[i - 1].number || line.box[1] <= headings[i - 1].line.box[3]))
  )) return;

  const index = headings.findIndex((heading) => heading.number === number);
  if (index < 0) return { number, lines: [] };
  const top = headings[index].line.box[1];
  const bottom = headings[index + 1]?.line.box[1] ?? 1000;
  return { number, lines: lines.filter((line) => line.box[1] >= top && line.box[3] <= bottom) };
}
