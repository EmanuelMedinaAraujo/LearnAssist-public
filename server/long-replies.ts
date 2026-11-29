import type { Lang } from "../shared/schema.ts";

const REPLIES = {
  confirm: {
    en: "Yes, that's correct.",
    de: "Ja, das stimmt.",
    fr: "Oui, c'est correct.",
  },
  confirm_not_wrong: {
    en: "Your written work is correct.",
    de: "Dein schriftlicher Lösungsweg ist richtig.",
    fr: "Ton travail écrit est correct.",
  },
  clarify: {
    en: "Which exercise or line would you like me to check?",
    de: "Welche Aufgabe oder Zeile soll ich mir anschauen?",
    fr: "Quel exercice ou quelle ligne veux-tu que je vérifie ?",
  },
  show_work: {
    en: "Can you write down the step you want to check?",
    de: "Kannst du den Schritt aufschreiben, den du überprüfen möchtest?",
    fr: "Peux-tu écrire l'étape que tu veux vérifier ?",
  },
  first_step: {
    en: "What changes between the problem statement and your first line?",
    de: "Was ändert sich zwischen der Aufgabenstellung und deiner ersten Zeile?",
    fr: "Qu'est-ce qui change entre l'énoncé et ta première ligne ?",
  },
  last_step: {
    en: "What changes between your last two lines?",
    de: "Was ändert sich zwischen deinen letzten beiden Zeilen?",
    fr: "Qu'est-ce qui change entre tes deux dernières lignes ?",
  },
  meaning: {
    en: "How could you check whether those two lines mean the same thing?",
    de: "Wie kannst du prüfen, ob die beiden Zeilen dasselbe bedeuten?",
    fr: "Comment pourrais-tu vérifier que ces deux lignes veulent dire la même chose ?",
  },
  both_sides: {
    en: "What did you do to each side in that step?",
    de: "Was hast du in diesem Schritt auf jeder Seite gemacht?",
    fr: "Qu'as-tu fait de chaque côté à cette étape ?",
  },
  sign: {
    en: "What determines the sign of that term?",
    de: "Wovon hängt das Vorzeichen dieses Terms ab?",
    fr: "Qu'est-ce qui détermine le signe de ce terme ?",
  },
  original_check: {
    en: "How could you check your result using the original problem?",
    de: "Wie könntest du dein Ergebnis mit der ursprünglichen Aufgabe überprüfen?",
    fr: "Comment pourrais-tu vérifier ton résultat avec l'énoncé de départ ?",
  },
  units: {
    en: "What units should that quantity have?",
    de: "Welche Einheit sollte diese Größe haben?",
    fr: "Quelle unité devrait avoir cette grandeur ?",
  },
  derivative_terms: {
    en: "Where does each term in your derivative come from?",
    de: "Woher kommt jeder Term in deiner Ableitung?",
    fr: "D'où vient chaque terme de ta dérivée ?",
  },
  second_derivative: {
    en: "How did you go from the first derivative to the second?",
    de: "Wie bist du von der ersten zur zweiten Ableitung gekommen?",
    fr: "Comment es-tu passé de la première dérivée à la seconde ?",
  },
  end_behavior: {
    en: "Which term matters most when x is far from zero?",
    de: "Welcher Term ist am wichtigsten, wenn x weit von null entfernt ist?",
    fr: "Quel terme compte le plus quand x est loin de zéro ?",
  },
  assumption: {
    en: "Which assumption are you using in that step?",
    de: "Welche Annahme verwendest du in diesem Schritt?",
    fr: "Quelle hypothèse utilises-tu à cette étape ?",
  },
  bounds: {
    en: "What are the first and last terms you are counting?",
    de: "Welchen ersten und letzten Term zählst du mit?",
    fr: "Quels sont le premier et le dernier terme que tu comptes ?",
  },
  task_goal: {
    en: "What is the problem asking you to find?",
    de: "Was sollst du in der Aufgabe herausfinden?",
    fr: "Qu'est-ce que l'énoncé te demande de trouver ?",
  },
} satisfies Record<string, Record<Lang, string>>;

const LINE_REPLY: Record<Lang, (n: number) => string> = {
  en: (n) => `What changes in the step that leads to line ${n}?`,
  de: (n) => `Was ändert sich in dem Schritt, der zu Zeile ${n} führt?`,
  fr: (n) => `Qu'est-ce qui change dans l'étape qui mène à la ligne ${n} ?`,
};

const LINE_IDS = new Map<string, number>(Array.from({ length: 39 }, (_, i) => [`line_${i + 2}`, i + 2]));

export const LONG_REPLY_CHOICES = Object.entries(REPLIES).map(([id, { en }]) => `${id}: ${en}`).join("\n");
export const LONG_REPLY_IDS = [...Object.keys(REPLIES), ...LINE_IDS.keys(), "fallback"];

export function renderLongReply(content: string, lang: Lang): string | null {
  if (!Object.hasOwn(LINE_REPLY, lang)) return null;
  const choice = content.trim();
  if (Object.hasOwn(REPLIES, choice)) return REPLIES[choice as keyof typeof REPLIES][lang] ?? null;
  const line = LINE_IDS.get(choice);
  return line === undefined ? null : LINE_REPLY[lang](line);
}
