import { DECKS, SCRIPT, SCRIPT_FILE } from "./content.ts";
import { NOTES } from "./handwritten.ts";

export type Category = "paraphrase" | "keyword" | "notation" | "crosslingual" | "figure" | "script" | "hardneg" | "spoken" | "handwritten";

export interface BenchQuery {
  id: string;
  q: string;
  lang: "en" | "de";
  gold: { source: string; page: number }[];
  category: Category;
}

type Raw = [q: string, lang: "en" | "de", gold: string[]];

const RAW: Record<Category, Raw[]> = {
  paraphrase: [
    ["what happens if all my x's disappear and I'm left with a true statement", "en", ["L1:special"]],
    ["how can I tell how many answers a second degree equation will have without actually solving it", "en", ["L3:discr"]],
    ["is there a shortcut to verify my two solutions using what they add up to and multiply to", "en", ["L3:vieta"]],
    ["how do I find out where a curve goes up and where it goes down", "en", ["L5:mono", "L5:signchart"]],
    ["why can't I just split the root of a sum into two separate roots", "en", ["L4:simproots"]],
    ["how long until a radioactive sample has lost half of its amount", "en", ["L4:growth"]],
    ["what is the steepness of the line that just touches the curve at one point", "en", ["L5:secant"]],
    ["which bracket goes at the end that never stops", "en", ["L1:interval"]],
    ["how do I get the unknown down from up in the power", "en", ["L4:expeq"]],
    ["where does the U-shaped graph turn around", "en", ["L3:parabola"]],
    ["why does less-than turn into greater-than when I flip the signs of both sides", "en", ["L1:neg"]],
  ],
  keyword: [
    ["what is the quadratic formula", "en", ["L3:formula"]],
    ["explain the product rule for derivatives", "en", ["L5:product"]],
    ["what does the discriminant tell me about the roots", "en", ["L3:discr"]],
    ["what are the logarithm rules for products and quotients", "en", ["L4:logrules"]],
    ["how do compound inequalities with three parts work", "en", ["L1:compound"]],
    ["chain rule outer derivative times inner derivative example", "en", ["L5:chain"]],
    ["what is the change of base formula for logarithms", "en", ["L4:base"]],
    ["absolute value equation with two cases", "en", ["L3:abseq"]],
    ["rule for negative exponents", "en", ["L4:negexp"]],
    ["second derivative test for a local maximum", "en", ["L5:second"]],
    ["how do I check my inequality solution with a test value", "en", ["L1:check"]],
  ],
  notation: [
    ["f'(x) < 0", "en", ["L5:mono"]],
    ["(-infinity, 3]", "en", ["L1:interval"]],
    ["b^2 - 4ac < 0", "en", ["L3:discr"]],
    ["a^(-n) = 1/a^n", "en", ["L4:negexp"]],
    ["log(x^n) = n log(x)", "en", ["L4:logrules", "L4:expeq"]],
    ["|x - 2| < 3", "en", ["L3:absineq"]],
    ["(f g)' = f' g + f g'", "en", ["L5:product"]],
    ["m = (y2 - y1) / (x2 - x1)", "en", ["L2:steigung"]],
    ["x1 + x2 = -p", "en", ["L3:vieta"]],
    ["-2x <= 8", "en", ["L1:neg"]],
    ["8^(2/3)", "en", ["L4:rootspow"]],
  ],
  crosslingual: [
    ["Wie viele reelle Lösungen hat eine quadratische Gleichung, wenn die Diskriminante negativ ist?", "de", ["L3:discr"]],
    ["Warum muss ich das Ungleichheitszeichen umdrehen, wenn ich durch eine negative Zahl teile?", "de", ["L1:neg"]],
    ["Was besagt die Kettenregel beim Ableiten?", "de", ["L5:chain"]],
    ["Wie bekomme ich die Unbekannte aus dem Exponenten heraus?", "de", ["L4:expeq"]],
    ["Wann ist eine Funktion streng monoton fallend?", "de", ["L5:mono"]],
    ["Was ist der Unterschied zwischen runden und eckigen Klammern bei Intervallen?", "de", ["L1:interval"]],
    ["which values of x am I not allowed to plug in when there is a fraction", "en", ["L2:defb"]],
    ["how do I calculate the slope of a line through two points", "en", ["L2:steigung"]],
    ["does replacing x by x minus c move the graph to the left or to the right", "en", ["L2:verschieb"]],
    ["what is a zero of a linear function and where is it on the graph", "en", ["L2:nullst"]],
    ["how do I know if a graph is a function at all, the vertical line thing", "en", ["L2:vertikal"]],
    ["is f of g of x the same as g of f of x", "en", ["L2:verkett"]],
  ],
  figure: [
    ["the number line with a filled dot at 2 and the arrow going right, what inequality is that", "en", ["L1:fig_numberline"]],
    ["can you show me the picture of the straight line with the slope triangle", "en", ["L2:fig_line"]],
    ["the parabola that opens downwards with its top point marked", "en", ["L3:fig_parabola"]],
    ["the V-shaped graph with the corner at 1", "en", ["L3:fig_v"]],
    ["graph of exponential growth going through (0, 1)", "en", ["L4:fig_exp"]],
    ["the logarithm curve that crosses the x-axis at 1", "en", ["L4:fig_log"]],
    ["the drawing where a straight line just touches the curve in one point", "en", ["L5:fig_tangent"]],
    ["the chart with plus minus plus and arrows up and down for f prime", "en", ["L5:fig_sign"]],
    ["Wo ist die Abbildung mit der steigenden Geraden und dem Steigungsdreieck?", "de", ["L2:fig_line"]],
  ],
  script: [
    ["what is the triangle inequality for absolute values", "en", ["S:p1"]],
    ["how does polynomial long division work and what is the factor theorem", "en", ["S:p3"]],
    ["how do I solve a system of two linear equations by elimination", "en", ["S:p2"]],
    ["what does it mean for a function to be injective", "en", ["S:p4"]],
    ["what is the compound interest formula with n compounding periods per year", "en", ["S:p5"]],
    ["what is the intermediate value theorem good for", "en", ["S:p6"]],
    ["how does Newton's method find a zero", "en", ["S:p7"]],
    ["how do I restrict the domain of x^2 so that it has an inverse", "en", ["S:p4"]],
    ["why are pH and decibels logarithmic scales", "en", ["S:p5"]],
    ["what are the three conditions for a function to be continuous at a point", "en", ["S:p6"]],
    ["when does a linear system have infinitely many solutions", "en", ["S:p2"]],
    ["how do I maximize the area of a rectangular field with a fixed length of fence", "en", ["S:p7"]],
  ],
  hardneg: [
    ["what is the sign of the derivative telling me", "en", ["L5:signchart", "L5:mono"]],
    ["how do I write the intervals where the function is increasing", "en", ["L5:mono"]],
    ["what are the roots of x^2 - 5x + 6", "en", ["L3:factor"]],
    ["how do I write the cube root as a power", "en", ["L4:rootspow"]],
    ["is the absolute value function differentiable at zero", "en", ["L5:def"]],
    ["how do I pick test points to check the sign in each interval of the derivative", "en", ["L5:signchart"]],
    ["what is the derivative of ln x", "en", ["L5:rules"]],
    ["where does a linear function cross the x axis", "en", ["L2:nullst"]],
    ["what is the vertex form of a parabola", "en", ["L3:parabola"]],
    ["what does |a - b| mean", "en", ["L3:abs"]],
    ["how do I solve an equation where the unknown is in the exponent like 2^x = 5", "en", ["L4:expeq"]],
  ],
  spoken: [
    ["um so like why does the sign flip when i divide by minus two", "en", ["L1:neg"]],
    ["ähm wie war das nochmal mit der steigung zwischen zwei punkten", "de", ["L2:steigung"]],
    ["okay so the discriminant thing is negative what does that mean", "en", ["L3:discr"]],
    ["uh how do i do the derivative of like x squared times sine x", "en", ["L5:product"]],
    ["so um when do i use a round bracket and when a square one", "en", ["L1:interval"]],
    ["ähm wie bekomme ich das x aus dem exponenten raus", "de", ["L4:expeq"]],
    ["wait is the square root of a plus b the same as root a plus root b", "en", ["L4:simproots"]],
    ["um how do i find where the function goes up and down using the derivative", "en", ["L5:mono", "L5:signchart"]],
    ["so like what's the rule for log of x times y", "en", ["L4:logrules"]],
    ["ähm also bei betrag kleiner als drei wie mach ich das", "de", ["L3:absineq"]],
    ["uh what if i get zero equals zero at the end", "en", ["L1:special"]],
  ],
  handwritten: [
    ["when does a sequence settle down on one single number", "en", ["H1:limits"]],
    ["is a sequence that is bounded and increasing always convergent", "en", ["H1:limits"]],
    ["what do you get if you keep adding halves forever", "en", ["H1:geometric"]],
    ["formula for the sum of a geometric series", "en", ["H1:geometric"]],
    ["how can I approximate e to the x with a polynomial", "en", ["H1:taylor"]],
    ["does one plus a half plus a third and so on grow forever", "en", ["H1:ratio"]],
    ["how does the ratio test work", "en", ["H1:ratio"]],
    ["what is the antiderivative of one over x", "en", ["H2:stamm"]],
    ["how do I integrate a product of two functions", "en", ["H2:partiell"]],
    ["the drawing with the shaded region below a curve between a and b", "en", ["H2:flaeche"]],
    ["Was ist eine Stammfunktion?", "de", ["H2:stamm"]],
    ["Warum muss ich beim Integrieren plus C schreiben?", "de", ["H2:stamm"]],
    ["Wie berechne ich die Fläche unter einer Kurve?", "de", ["H2:flaeche"]],
    ["Was passiert mit Flächen unterhalb der x-Achse?", "de", ["H2:flaeche"]],
    ["Wie integriere ich x mal e hoch x?", "de", ["H2:partiell"]],
    ["Wann benutze ich Substitution beim Integrieren?", "de", ["H2:subst"]],
    ["Wie nähere ich sin x durch ein Polynom an?", "de", ["H1:taylor"]],
  ],
};

export function resolveKey(key: string): { source: string; page: number } {
  const [deckId, slideKey] = key.split(":");
  const notes = NOTES.find((n) => n.id === deckId);
  if (notes) {
    const i = notes.pages.findIndex((p) => p.key === slideKey);
    if (i < 0) throw new Error(`unknown handwritten page ${key}`);
    return { source: notes.file, page: i + 1 };
  }
  if (deckId === "S") {
    const i = SCRIPT.findIndex((p) => p.key === slideKey);
    if (i < 0) throw new Error(`unknown script page ${key}`);
    return { source: SCRIPT_FILE, page: i + 1 };
  }
  const deck = DECKS.find((d) => d.id === deckId);
  const i = deck?.slides.findIndex((s) => s.key === slideKey) ?? -1;
  if (!deck || i < 0) throw new Error(`unknown slide ${key}`);
  return { source: deck.file, page: i + 1 };
}

const PREFIX: Record<Category, string> = { paraphrase: "para", keyword: "kw", notation: "not", crosslingual: "xl", figure: "fig", script: "scr", hardneg: "hn", spoken: "sp", handwritten: "hw" };

export const QUERIES: BenchQuery[] = (Object.keys(RAW) as Category[]).flatMap((category) =>
  RAW[category].map(([q, lang, gold], i) => ({ id: `${PREFIX[category]}-${String(i + 1).padStart(2, "0")}`, q, lang, gold: gold.map(resolveKey), category })),
);

export const GOLD_KEYS: Record<string, string[]> = Object.fromEntries(
  (Object.keys(RAW) as Category[]).flatMap((c) => RAW[c].map(([, , gold], i) => [`${PREFIX[c]}-${String(i + 1).padStart(2, "0")}`, gold])),
);
