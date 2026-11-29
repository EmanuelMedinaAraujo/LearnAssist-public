export type FigureKind = "numberline" | "line_slope" | "parabola_down" | "v_shape" | "exp_growth" | "log_curve" | "tangent" | "sign_chart";

export interface Slide {
  key: string;
  title: string;
  lines: string[];
  figure?: { kind: FigureKind; shows: string };
}

export interface Deck {
  id: "L1" | "L2" | "L3" | "L4" | "L5";
  file: string;
  lang: "en" | "de";
  footer: string;
  slides: Slide[];
}

export interface ScriptPage {
  key: string;
  sections: { heading: string; paragraphs: string[] }[];
}

export const DECKS: Deck[] = [
  {
    id: "L1",
    file: "L1-linear-equations-inequalities.pdf",
    lang: "en",
    footer: "Mathematics 1, Lecture 1",
    slides: [
      { key: "overview", title: "Lecture 1: Linear equations and inequalities", lines: ["Mathematics 1, winter term", "Today: solving linear equations step by step", "Linear inequalities and when the symbol reverses", "Interval notation and the number line"] },
      { key: "lineq", title: "What is a linear equation?", lines: ["A linear equation in one variable has the form a x + b = c with a != 0.", "The variable appears only to the first power.", "Goal: isolate x on one side.", "Example: 3x + 5 = 20 gives x = 5."] },
      { key: "equiv", title: "Equivalence transformations", lines: ["Adding or subtracting the same number on both sides keeps the solution set.", "Multiplying or dividing both sides by the same non-zero number keeps it too.", "Never divide by an expression that might be zero.", "Always write the step you apply next to the line."] },
      { key: "brackets", title: "Equations with brackets and fractions", lines: ["First expand brackets: 2(x - 3) = 4 becomes 2x - 6 = 4.", "Clear fractions by multiplying with the common denominator.", "Example: x/3 + x/6 = 2, multiply by 6: 2x + x = 12, so x = 4."] },
      { key: "special", title: "Special cases", lines: ["0 = 5 after simplifying: the equation has no solution.", "0 = 0 after simplifying: every real number is a solution.", "Check which case you have before writing x = ..."] },
      { key: "ineq", title: "Linear inequalities", lines: ["An inequality compares two expressions with <, >, <= or >=.", "The solution is usually a whole range of numbers, not a single value.", "Example: x + 4 < 9 gives x < 5."] },
      { key: "neg", title: "Multiplying or dividing by a negative number", lines: ["When you multiply or divide both sides by a negative number,", "the inequality symbol must be reversed: < becomes > and <= becomes >=.", "Example: -2x <= 8, divide by -2: x >= -4.", "Reason: multiplying by -1 mirrors the number line and swaps the order."] },
      { key: "interval", title: "Interval notation", lines: ["Solution sets are written as intervals.", "Round bracket: endpoint excluded. Square bracket: endpoint included.", "x <= 3 is written (-infinity, 3]; x > -1 is written (-1, infinity).", "Infinity always gets a round bracket."] },
      { key: "fig_numberline", title: "Figure 1", lines: [], figure: { kind: "numberline", shows: "number line from -2 to 6 with a filled (closed) dot at 2 and the ray shaded to the right: x >= 2" } },
      { key: "compound", title: "Compound inequalities", lines: ["-1 < 2x + 3 <= 7 means both parts hold at once.", "Apply each step to all three parts: -4 < 2x <= 4, so -2 < x <= 2.", "Solution set: (-2, 2]."] },
      { key: "word", title: "Word problems", lines: ["Translate the text into an inequality before calculating.", "Example: a phone plan costs 10 euro plus 0.05 euro per minute", "and the bill must stay below 25 euro: 10 + 0.05m < 25.", "Answer in words: fewer than 300 minutes."] },
      { key: "check", title: "Checking your solution", lines: ["Pick a test value from your solution set and substitute it into the original inequality.", "Also pick a value outside the set: the statement should be false.", "Boundary points need extra care: included or not?"] },
      { key: "mistakes", title: "Common mistakes", lines: ["Forgetting to reverse the symbol after dividing by a negative coefficient.", "Dropping the minus sign when expanding -(x - 2).", "Writing a square bracket next to infinity."] },
      { key: "summary", title: "Summary", lines: ["Linear equations: isolate x with equivalence transformations.", "Inequalities: same steps, but reverse the symbol for negative factors.", "Write solution sets in interval notation and check with a test value."] },
    ],
  },
  {
    id: "L2",
    file: "L2-funktionen-graphen.pdf",
    lang: "de",
    footer: "Mathematik 1, Vorlesung 2",
    slides: [
      { key: "overview", title: "Vorlesung 2: Funktionen und Graphen", lines: ["Mathematik 1, Wintersemester", "Heute: Was ist eine Funktion?", "Definitionsbereich und Wertebereich", "Lineare Funktionen, Steigung und Verschiebungen von Graphen"] },
      { key: "funktion", title: "Was ist eine Funktion?", lines: ["Eine Funktion ordnet jedem Element x der Definitionsmenge genau einen Wert f(x) zu.", "Schreibweise: f: D -> R, x -> f(x).", "Ein Kreis im Koordinatensystem ist kein Graph einer Funktion."] },
      { key: "vertikal", title: "Vertikalentest", lines: ["Jede senkrechte Gerade schneidet den Graphen einer Funktion höchstens einmal.", "Schneidet eine senkrechte Gerade den Graphen zweimal, ist es keine Funktion.", "Beispiel: y^2 = x beschreibt keine Funktion von x."] },
      { key: "defb", title: "Definitionsbereich", lines: ["Der Definitionsbereich enthält alle x, für die der Term definiert ist.", "Nenner dürfen nicht null werden: f(x) = 1/(x - 2) hat D = R ohne {2}.", "Unter einer Quadratwurzel darf nichts Negatives stehen: sqrt(x - 1) braucht x >= 1."] },
      { key: "wertb", title: "Wertebereich", lines: ["Der Wertebereich ist die Menge aller Funktionswerte f(x).", "f(x) = x^2 hat den Wertebereich [0, unendlich).", "Tipp: den Graphen skizzieren und an der y-Achse ablesen."] },
      { key: "linear", title: "Lineare Funktionen", lines: ["f(x) = m x + b mit Steigung m und y-Achsenabschnitt b.", "m > 0: der Graph steigt, m < 0: der Graph fällt.", "b ist der Funktionswert an der Stelle x = 0."] },
      { key: "steigung", title: "Steigung berechnen", lines: ["Durch zwei Punkte (x1, y1) und (x2, y2): m = (y2 - y1) / (x2 - x1).", "Steigungsdreieck: eine Einheit nach rechts, m Einheiten nach oben.", "Beispiel: durch (1, 3) und (3, 7) ist m = 2."] },
      { key: "fig_line", title: "Abbildung 1", lines: [], figure: { kind: "line_slope", shows: "rising straight line y = x + 1 with a slope triangle (one unit right, one unit up) drawn under it" } },
      { key: "nullst", title: "Nullstellen", lines: ["Eine Nullstelle ist ein x mit f(x) = 0.", "Dort schneidet der Graph die x-Achse.", "Bei f(x) = 2x - 6 liegt die Nullstelle bei x = 3."] },
      { key: "verschieb", title: "Verschiebungen von Graphen", lines: ["f(x) + c verschiebt den Graphen um c nach oben.", "f(x - c) verschiebt den Graphen um c nach rechts, nicht nach links!", "-f(x) spiegelt den Graphen an der x-Achse."] },
      { key: "streck", title: "Streckung und Stauchung", lines: ["a * f(x) mit a > 1 streckt den Graphen in y-Richtung.", "f(k x) mit k > 1 staucht den Graphen in x-Richtung.", "Reihenfolge beachten: erst strecken, dann verschieben."] },
      { key: "verkett", title: "Verkettung von Funktionen", lines: ["(f o g)(x) = f(g(x)): zuerst g anwenden, dann f.", "Beispiel: f(x) = x^2, g(x) = x + 1, dann f(g(x)) = (x + 1)^2.", "Im Allgemeinen ist f(g(x)) nicht gleich g(f(x))."] },
      { key: "summary", title: "Zusammenfassung", lines: ["Funktion: jedem x genau ein f(x).", "Definitionsbereich: Nenner ungleich null, unter der Wurzel nichts Negatives.", "Lineare Funktion: Steigung m, Achsenabschnitt b; Verschiebungen durch f(x) + c und f(x - c)."] },
    ],
  },
  {
    id: "L3",
    file: "L3-quadratic-absolute-value.pdf",
    lang: "en",
    footer: "Mathematics 1, Lecture 3",
    slides: [
      { key: "overview", title: "Lecture 3: Quadratic equations and absolute value", lines: ["Mathematics 1, winter term", "Today: solving quadratic equations in three ways", "The discriminant and the parabola", "Absolute value equations and inequalities"] },
      { key: "quad", title: "Quadratic equations", lines: ["Standard form: a x^2 + b x + c = 0 with a != 0.", "The solutions are called roots or zeros.", "Three methods: factoring, completing the square, the quadratic formula."] },
      { key: "factor", title: "Solving by factoring", lines: ["If the left side factors as (x - p)(x - q) = 0, then x = p or x = q.", "A product is zero exactly when one factor is zero.", "Example: x^2 - 5x + 6 = (x - 2)(x - 3), roots 2 and 3."] },
      { key: "complsq", title: "Completing the square", lines: ["Rewrite x^2 + 6x + 2 = 0 as (x + 3)^2 - 7 = 0.", "Add and subtract (b/2)^2 to build a perfect square.", "This also gives the vertex form of the parabola."] },
      { key: "formula", title: "The quadratic formula", lines: ["x = (-b +/- sqrt(b^2 - 4ac)) / (2a).", "Works for every quadratic equation, even when factoring is hard.", "Write a, b and c down first, including their signs."] },
      { key: "discr", title: "The discriminant", lines: ["D = b^2 - 4ac decides how many real roots there are.", "D > 0: two real roots, D = 0: one double root, D < 0: no real root.", "Example: x^2 + 2x + 5 = 0 has D = -16, so no real solution."] },
      { key: "parabola", title: "Parabolas and the vertex", lines: ["The graph of f(x) = a x^2 + b x + c is a parabola.", "a > 0: opens upwards, a < 0: opens downwards.", "Vertex at x = -b/(2a); vertex form f(x) = a(x - h)^2 + k with vertex (h, k)."] },
      { key: "fig_parabola", title: "Figure 2", lines: [], figure: { kind: "parabola_down", shows: "parabola opening downwards, f(x) = -(x - 2)^2 + 3, with its vertex (2, 3) marked by a dot" } },
      { key: "vieta", title: "Vieta's formulas", lines: ["For x^2 + p x + q = 0 with roots x1 and x2:", "x1 + x2 = -p and x1 * x2 = q.", "A quick check of your roots without substituting them."] },
      { key: "abs", title: "Absolute value", lines: ["|x| is the distance of x from 0 on the number line.", "|x| = x for x >= 0 and |x| = -x for x < 0.", "|a - b| is the distance between a and b."] },
      { key: "abseq", title: "Absolute value equations", lines: ["|x - 3| = 5 means x - 3 = 5 or x - 3 = -5.", "Solutions: x = 8 or x = -2.", "|expression| = negative number has no solution."] },
      { key: "absineq", title: "Absolute value inequalities", lines: ["|x - 2| < 3 means -3 < x - 2 < 3, so -1 < x < 5.", "|x| > 4 splits into two cases: x > 4 or x < -4.", "Less than: one interval. Greater than: two separate pieces."] },
      { key: "fig_v", title: "Figure 3", lines: [], figure: { kind: "v_shape", shows: "V-shaped graph of y = |x - 1| with its corner (vertex) at (1, 0)" } },
      { key: "summary", title: "Summary", lines: ["Quadratic equations: factor, complete the square or use the formula.", "The discriminant tells you the number of real roots before you solve.", "Absolute value: think distance and split into cases."] },
    ],
  },
  {
    id: "L4",
    file: "L4-powers-exp-log.pdf",
    lang: "en",
    footer: "Mathematics 1, Lecture 4",
    slides: [
      { key: "overview", title: "Lecture 4: Powers, exponentials and logarithms", lines: ["Mathematics 1, winter term", "Today: power rules and roots as powers", "Exponential growth and decay", "Logarithms and how to solve exponential equations"] },
      { key: "powrules", title: "Power rules", lines: ["a^m * a^n = a^(m+n) and a^m / a^n = a^(m-n).", "(a^m)^n = a^(m*n) and (a*b)^n = a^n * b^n.", "a^0 = 1 for every a != 0."] },
      { key: "negexp", title: "Negative exponents", lines: ["a^(-n) = 1 / a^n.", "Example: 2^(-3) = 1/8.", "A negative exponent does not make the result negative."] },
      { key: "rootspow", title: "Roots as powers", lines: ["The square root sqrt(a) is a^(1/2).", "The n-th root of a is a^(1/n); the n-th root of a^m is a^(m/n).", "Example: 8^(2/3) = (cube root of 8)^2 = 4."] },
      { key: "simproots", title: "Simplifying roots", lines: ["sqrt(a * b) = sqrt(a) * sqrt(b) for a, b >= 0.", "sqrt(a + b) is NOT sqrt(a) + sqrt(b): sqrt(9 + 16) = 5, not 7.", "Rationalize the denominator: 1/sqrt(2) = sqrt(2)/2."] },
      { key: "expfun", title: "Exponential functions", lines: ["f(x) = a * b^x with base b > 0 and b != 1.", "b > 1: exponential growth; 0 < b < 1: exponential decay.", "Every such graph passes through (0, a)."] },
      { key: "fig_exp", title: "Figure 4", lines: [], figure: { kind: "exp_growth", shows: "exponential growth curve y = 2^x, flat on the left, steep on the right, through the marked point (0, 1)" } },
      { key: "growth", title: "Growth and decay in practice", lines: ["A population growing by 5 percent per year: P(t) = P0 * 1.05^t.", "Half-life T: N(t) = N0 * (1/2)^(t/T).", "After three half-lives only one eighth of the substance is left."] },
      { key: "e", title: "The number e", lines: ["e = 2.71828... is the natural base.", "Continuous growth: N(t) = N0 * e^(k t).", "The function e^x is its own derivative."] },
      { key: "log", title: "Logarithms", lines: ["log_b(x) = y means b^y = x.", "The logarithm answers: which exponent gives x?", "log_b(1) = 0 and log_b(b) = 1 for every base b."] },
      { key: "logrules", title: "Logarithm rules", lines: ["log(x * y) = log(x) + log(y).", "log(x / y) = log(x) - log(y).", "log(x^n) = n * log(x). There is no rule for log(x + y)!"] },
      { key: "fig_log", title: "Figure 5", lines: [], figure: { kind: "log_curve", shows: "logarithm curve y = log_2(x), only for x > 0, crossing the x-axis at the marked point (1, 0)" } },
      { key: "expeq", title: "Solving exponential equations", lines: ["Take the logarithm of both sides: 3^x = 20 gives x = ln(20) / ln(3).", "Bring the exponent down with log(x^n) = n * log(x).", "Check: the argument of a logarithm must be positive."] },
      { key: "base", title: "Change of base", lines: ["log_b(x) = ln(x) / ln(b).", "Calculators usually only have ln and log10.", "Example: log_2(32) = ln(32) / ln(2) = 5."] },
      { key: "summary", title: "Summary", lines: ["Power rules: add exponents when multiplying, multiply them for a power of a power.", "Roots are powers with fractional exponents.", "Logarithms undo exponentials; use the rules to solve for the exponent."] },
    ],
  },
  {
    id: "L5",
    file: "L5-derivatives-monotonicity.pdf",
    lang: "en",
    footer: "Mathematics 1, Lecture 5",
    slides: [
      { key: "overview", title: "Lecture 5: Derivatives and monotonicity", lines: ["Mathematics 1, winter term", "Today: the derivative as a slope", "Differentiation rules", "Using the sign of f'(x) to find where a function increases or decreases"] },
      { key: "secant", title: "Secant and tangent", lines: ["The secant through (x0, f(x0)) and (x0 + h, f(x0 + h)) has slope (f(x0 + h) - f(x0)) / h.", "Let h go to 0: the secant turns into the tangent.", "The derivative f'(x0) is the slope of the tangent at x0."] },
      { key: "def", title: "Definition of the derivative", lines: ["f'(x) = lim (h -> 0) of (f(x + h) - f(x)) / h.", "If this limit exists, f is differentiable at x.", "|x| is not differentiable at 0: the graph has a corner there."] },
      { key: "fig_tangent", title: "Figure 6", lines: [], figure: { kind: "tangent", shows: "curve y = x^2 / 2 with a straight tangent line touching it at the single marked point (1, 0.5)" } },
      { key: "rules", title: "Basic rules", lines: ["Power rule: (x^n)' = n x^(n-1).", "Constant factor: (c f)' = c f'. Sum rule: (f + g)' = f' + g'.", "(e^x)' = e^x and (ln x)' = 1/x."] },
      { key: "product", title: "Product rule", lines: ["(f g)' = f' g + f g'.", "Example: (x^2 sin x)' = 2x sin x + x^2 cos x.", "Not (f g)' = f' g'!"] },
      { key: "quotient", title: "Quotient rule", lines: ["(f / g)' = (f' g - f g') / g^2.", "The denominator g must not be zero.", "Memory aid: low d-high minus high d-low, over low squared."] },
      { key: "chain", title: "Chain rule", lines: ["(f(g(x)))' = f'(g(x)) * g'(x).", "Outer derivative times inner derivative.", "Example: ((3x + 1)^5)' = 5(3x + 1)^4 * 3."] },
      { key: "mono", title: "Monotonicity", lines: ["If f'(x) > 0 on an interval, f is strictly increasing there.", "If f'(x) < 0 on an interval, f is strictly decreasing there.", "Write the monotonicity intervals, e.g. increasing on (-infinity, -1] and [1, infinity)."] },
      { key: "signchart", title: "Sign chart of the derivative", lines: ["Find all x with f'(x) = 0 and mark them on a number line.", "Pick a test point in each interval and check the sign of f'.", "+ means increasing, - means decreasing."] },
      { key: "fig_sign", title: "Figure 7", lines: [], figure: { kind: "sign_chart", shows: "sign chart of f'(x) with zeros at -1 and 1, signs + - + and arrows up, down, up" } },
      { key: "extrema", title: "Local maxima and minima", lines: ["At a local extremum of a differentiable f: f'(x0) = 0.", "Sign change of f' from + to -: local maximum; from - to +: local minimum.", "f'(x0) = 0 without a sign change: saddle point, e.g. x^3 at 0."] },
      { key: "second", title: "Second derivative test", lines: ["f'(x0) = 0 and f''(x0) < 0: local maximum.", "f'(x0) = 0 and f''(x0) > 0: local minimum.", "f''(x0) = 0: the test gives no decision, use the sign chart instead."] },
      { key: "sketch", title: "Example: curve sketching", lines: ["f(x) = x^3 - 3x: f'(x) = 3x^2 - 3 = 0 at x = -1 and x = 1.", "f' > 0 for |x| > 1 and f' < 0 for -1 < x < 1.", "Local maximum at (-1, 2), local minimum at (1, -2)."] },
      { key: "summary", title: "Summary", lines: ["The derivative is the slope of the tangent.", "Rules: power, product, quotient and chain rule.", "f' > 0: increasing, f' < 0: decreasing; extrema where f' changes sign."] },
    ],
  },
];

export const SCRIPT_FILE = "Script-Mathematics-1.pdf";

export const SCRIPT: ScriptPage[] = [
  {
    key: "p1",
    sections: [
      {
        heading: "1.1 About these notes",
        paragraphs: [
          "These notes accompany the lectures of Mathematics 1. The slides only show the main statements; the notes explain where the rules come from and contain the longer arguments that do not fit on a slide. Read the matching section before the exercise class and try the small examples yourself with pen and paper. If a statement in the notes seems obvious, try to find a number for which it would fail; this is the fastest way to see why the conditions in a rule are there.",
          "The exercises are grouped in the same order as the lectures. Each sheet starts with routine problems that practise one technique at a time and ends with one or two longer problems that combine several ideas. Do not skip the routine part: most mistakes in exams are not conceptual but happen in simple algebra, for example a lost minus sign when a bracket is expanded or a fraction that is cancelled incorrectly. Writing every transformation on its own line, with a short note about what you did, makes these slips easy to find later.",
        ],
      },
      {
        heading: "1.2 Ordering the real numbers",
        paragraphs: [
          "For any two real numbers a and b exactly one of the three statements a < b, a = b or a > b is true. This property is called trichotomy. The order is compatible with addition: if a < b, then a + c < b + c for every real number c. It is also compatible with multiplication by positive numbers: if a < b and c > 0, then a c < b c.",
          "Multiplication by a negative number behaves differently. Suppose a < b and c < 0. Then b - a is positive and -c is positive, so their product (b - a)(-c) is positive as well. Expanding gives a c - b c > 0, that is a c > b c. So the order of the two numbers is reversed. This short calculation is the whole reason why an inequality symbol turns around when both sides are multiplied by the same negative number. On the number line, multiplying by -1 is a reflection at the origin: the point that was further to the right ends up further to the left.",
          "The same argument shows what happens with reciprocals. If 0 < a < b, then 1/a > 1/b, because dividing the inequality a < b by the positive number a b gives 1/b < 1/a. Taking reciprocals therefore also reverses the order, but only when both numbers have the same sign. For numbers of different signs, such as -2 < 3, the reciprocals keep their order: -1/2 < 1/3. Whenever you transform an inequality, ask yourself whether the operation is increasing or decreasing; increasing operations keep the symbol, decreasing ones reverse it.",
        ],
      },
      {
        heading: "1.3 The triangle inequality",
        paragraphs: [
          "The absolute value |a| measures the distance between a and zero. Two properties are used again and again. First, |a b| = |a| |b|, so the absolute value of a product is the product of the absolute values. Second, the triangle inequality states that |a + b| <= |a| + |b| for all real numbers a and b. Equality holds exactly when a and b have the same sign or one of them is zero. A useful consequence is the reverse triangle inequality | |a| - |b| | <= |a - b|, which says that two numbers that are close to each other also have absolute values that are close to each other.",
          "The triangle inequality also explains how absolute value inequalities with several terms can be estimated. For example, if |x - 1| < 0.1 and |y - 2| < 0.1, then |(x + y) - 3| <= |x - 1| + |y - 2| < 0.2, so the sum x + y differs from 3 by less than two tenths.",
          "The name comes from geometry: in a triangle, one side is never longer than the other two sides together. For real numbers the triangle is degenerate and lies on a line, but the statement is the same. When you estimate errors in a calculation, the triangle inequality lets you add the individual error bounds to get a bound for the total error.",
        ],
      },
    ],
  },
  {
    key: "p2",
    sections: [
      {
        heading: "2.1 Systems of two linear equations",
        paragraphs: [
          "A system of two linear equations in the unknowns x and y, such as 2x + y = 7 and x - y = 2, asks for all pairs (x, y) that satisfy both equations at the same time. Geometrically each equation describes a straight line in the plane, and a solution is a point that lies on both lines.",
          "In the substitution method one equation is solved for one variable, for example y = 7 - 2x, and the result is inserted into the other equation. This leaves one equation with one unknown: x - (7 - 2x) = 2, so 3x = 9 and x = 3, and then y = 1. In the elimination method the equations are added or subtracted after multiplying them with suitable numbers so that one variable cancels. Adding the two equations above eliminates y immediately and gives 3x = 9. Elimination is usually faster when the coefficients are integers, while substitution is convenient when one variable already has the coefficient 1.",
          "Whichever method you use, insert the result into both original equations at the end. A solution that satisfies only one of them points to an arithmetic error, most often in the step where a whole equation was multiplied by a number and one term was forgotten. Writing the system with aligned columns for x, y and the constant term helps to keep the bookkeeping clean, especially when negative coefficients are involved.",
        ],
      },
      {
        heading: "2.2 How many solutions?",
        paragraphs: [
          "Two lines in the plane can intersect in exactly one point, be parallel and distinct, or coincide. Correspondingly a linear system has exactly one solution, no solution or infinitely many solutions. You notice the second case during elimination when a false statement such as 0 = 4 appears: the lines are parallel and never meet. The third case shows up as a true statement such as 0 = 0: both equations describe the same line, and every point of that line is a solution. In that case you describe the solution set with a parameter, for example x = t and y = 7 - 2t for any real number t.",
          "The number of solutions can be read off the coefficients before any calculation. For the system a x + b y = e and c x + d y = f the expression a d - b c, called the determinant, decides the case: if it is not zero, there is exactly one solution. If it is zero, the two lines have the same slope, and the system has either no solution or infinitely many, depending on the constants on the right-hand side.",
        ],
      },
      {
        heading: "2.3 Outlook: Gaussian elimination",
        paragraphs: [
          "For larger systems with three or more unknowns the elimination idea is organised in a scheme called Gaussian elimination. The coefficients are written in a matrix, and row operations transform it into a staircase shape, the row echelon form. Allowed row operations are swapping two rows, multiplying a row by a non-zero number and adding a multiple of one row to another. None of them changes the solution set. Once the staircase shape is reached, the unknowns are computed from the bottom row upwards by back substitution. This procedure is treated in detail in the linear algebra course; here it is enough to recognise it as a systematic version of what you already do by hand.",
        ],
      },
    ],
  },
  {
    key: "p3",
    sections: [
      {
        heading: "3.1 Polynomials",
        paragraphs: [
          "A polynomial is an expression of the form p(x) = a_n x^n + ... + a_1 x + a_0 with real coefficients. The largest exponent n with a non-zero coefficient is the degree. Linear functions are polynomials of degree one and quadratic functions are polynomials of degree two. A polynomial of degree n has at most n real zeros, which is why a quadratic equation never has more than two solutions.",
          "Polynomials are added and multiplied term by term. When two polynomials are multiplied, the degrees add: a polynomial of degree two times a polynomial of degree three has degree five. For large values of |x| the term with the highest power dominates, so the leading coefficient and the degree alone decide whether the graph goes up or down at the far left and the far right. A polynomial of odd degree always has at least one real zero, because its values go from minus infinity to plus infinity.",
        ],
      },
      {
        heading: "3.2 Polynomial long division",
        paragraphs: [
          "Polynomials can be divided in the same way as numbers in written long division. To divide x^3 - 2x^2 - 5x + 6 by x - 1, divide the leading terms: x^3 divided by x gives x^2. Multiply x^2 by the divisor, subtract the result and bring down the next term. Repeating this gives the quotient x^2 - x - 6 with remainder 0. In general the division of p(x) by d(x) gives a quotient q(x) and a remainder r(x) whose degree is smaller than the degree of d(x), so that p(x) = q(x) d(x) + r(x).",
        ],
      },
      {
        heading: "3.3 The factor theorem and guessing zeros",
        paragraphs: [
          "The factor theorem connects zeros and factors: a number a is a zero of the polynomial p, that is p(a) = 0, exactly when the linear factor (x - a) divides p without remainder. In the example above p(1) = 1 - 2 - 5 + 6 = 0, so x - 1 is a factor and p(x) = (x - 1)(x^2 - x - 6) = (x - 1)(x - 3)(x + 2). Once one zero of a cubic polynomial is known, long division reduces the problem to a quadratic equation, which can then be solved with the quadratic formula.",
          "How do you find the first zero? If all coefficients are integers and the leading coefficient is 1, every integer zero must divide the constant term a_0. This is the rational root test in its simplest form. For x^3 - 2x^2 - 5x + 6 the candidates are therefore 1, -1, 2, -2, 3, -3, 6 and -6, and trying them one after another quickly finds 1, 3 and -2. If none of the candidates works, the polynomial has no integer zeros and numerical methods such as bisection or Newton's method are needed.",
          "Factoring a polynomial completely is useful far beyond solving equations. The factored form shows the sign of the polynomial on each interval between its zeros, which is exactly the information needed for polynomial inequalities and later for sign charts of derivatives.",
        ],
      },
    ],
  },
  {
    key: "p4",
    sections: [
      {
        heading: "4.1 Injective, surjective, bijective",
        paragraphs: [
          "A function f from a set D to a set W is called injective if different inputs always give different outputs: from f(x1) = f(x2) it follows that x1 = x2. In the graph of a real function this means that every horizontal line meets the graph at most once, the horizontal line test. The function f(x) = x^3 is injective, the function f(x) = x^2 on all real numbers is not, because f(-2) = f(2) = 4.",
          "The function is called surjective if every element of W is actually reached as a value, so the range equals the whole target set W. A function that is both injective and surjective is called bijective. Exactly the bijective functions can be inverted: for every y in W there is exactly one x in D with f(x) = y.",
          "Whether a function is injective or surjective depends on the chosen sets, not only on the formula. The function f(x) = x^2 is not surjective as a function into all real numbers, because negative numbers are never reached, but it is surjective onto the set [0, infinity). In exercises, always state the domain D and the target set W before you decide.",
        ],
      },
      {
        heading: "4.2 Inverse functions",
        paragraphs: [
          "The inverse function f^(-1) undoes f: f^(-1)(f(x)) = x for all x in D and f(f^(-1)(y)) = y for all y in W. To compute it, solve the equation y = f(x) for x and then rename the variables. For f(x) = 2x + 3 this gives x = (y - 3)/2, so f^(-1)(x) = (x - 3)/2. The graph of the inverse function is the mirror image of the graph of f at the line y = x, because the roles of the two coordinates are exchanged. Note that f^(-1) is not the same as 1/f; the exponent -1 here denotes the inverse function and not the reciprocal.",
          "Not every inverse can be written down with a formula. The function f(x) = x + e^x is strictly increasing and therefore invertible, but the equation y = x + e^x cannot be solved for x with elementary functions. Its inverse still exists; its values can be computed numerically, and its derivative can be found from the rule that the derivative of the inverse at f(a) equals 1/f'(a).",
        ],
      },
      {
        heading: "4.3 Restricting the domain",
        paragraphs: [
          "A function that is not injective can often be made invertible by restricting its domain. The square function f(x) = x^2 is not injective on all real numbers, but on the restricted domain [0, infinity) it is strictly increasing and therefore injective. On this domain its inverse is the square root function, f^(-1)(x) = sqrt(x). If you restrict instead to (-infinity, 0], the inverse is -sqrt(x). The same idea defines the inverse trigonometric functions: the sine function is restricted to the interval [-pi/2, pi/2] before its inverse arcsin is defined. Exponential and logarithm functions are a pair of inverse functions without any restriction: ln(e^x) = x for all x and e^(ln x) = x for all x > 0.",
        ],
      },
    ],
  },
  {
    key: "p5",
    sections: [
      {
        heading: "5.1 Compound interest",
        paragraphs: [
          "Exponential functions appear naturally in finance. If a capital P is invested at an annual interest rate r and the interest is added once per year, the capital after t years is P(1 + r)^t. If the interest is credited n times per year, each period uses the rate r/n and there are n t periods, so the capital grows to A = P(1 + r/n)^(n t). For P = 1000 euro, r = 0.04 and monthly compounding (n = 12) the capital after ten years is about 1490.83 euro, slightly more than the 1480.24 euro with yearly compounding.",
          "Letting the number of periods n grow without bound leads to continuous compounding. The expression (1 + r/n)^n approaches e^r, so the capital becomes A = P e^(r t). This is the reason why the number e appears in growth processes that happen continuously rather than in steps. To find how long it takes to double the capital, solve 2 = e^(r t), which gives t = ln(2)/r; for r = 0.04 this is about 17.3 years.",
          "Interest rates are often quoted as a nominal rate together with the compounding frequency. The effective annual rate tells you what the investment really earns in one year: (1 + r/n)^n - 1. For a nominal rate of 4 percent with monthly compounding the effective rate is about 4.07 percent. Comparing offers with different compounding frequencies only makes sense after converting them to effective rates.",
        ],
      },
      {
        heading: "5.2 Logarithmic scales",
        paragraphs: [
          "Some quantities vary over so many orders of magnitude that a linear scale is useless. Logarithmic scales compress such ranges. The pH value of a solution is defined as pH = -log10 of the hydrogen ion concentration; a solution with pH 3 is ten times more acidic than one with pH 4. The loudness of sound is measured in decibels, L = 10 log10(I / I0), so an increase of 10 decibels means ten times the intensity. The magnitude of earthquakes is measured on a logarithmic scale as well.",
          "On a logarithmic axis, equal distances correspond to equal factors instead of equal differences. A graph of exponential growth plotted with a logarithmic y-axis becomes a straight line, whose slope is the growth constant. This is often used to check whether measured data really follows an exponential law.",
        ],
      },
      {
        heading: "5.3 A warning about rounding",
        paragraphs: [
          "When you solve exponential equations numerically, keep enough digits in intermediate results. Because the unknown sits in the exponent, a small rounding error in a logarithm can change the final answer noticeably. Round only at the very end and state how many digits are meaningful.",
        ],
      },
    ],
  },
  {
    key: "p6",
    sections: [
      {
        heading: "6.1 Limits",
        paragraphs: [
          "The limit of f(x) as x approaches a describes the value that f(x) gets arbitrarily close to when x gets close to a, without caring about the value at a itself. For example (x^2 - 1)/(x - 1) is not defined at x = 1, but for all other x it equals x + 1, so its limit as x approaches 1 is 2. Sometimes the behaviour on the two sides differs. The one-sided limits from the left and from the right are written with x approaching a from below and from above. The function 1/x tends to minus infinity from the left of 0 and to plus infinity from the right, so it has no limit at 0. The limit exists exactly when both one-sided limits exist and are equal.",
        ],
      },
      {
        heading: "6.2 Continuity",
        paragraphs: [
          "A function f is continuous at a point a if three conditions hold: f(a) is defined, the limit of f(x) as x approaches a exists, and this limit equals f(a). Informally, you can draw the graph near a without lifting the pen. Polynomials, exponential functions and the sine and cosine functions are continuous everywhere. Rational functions are continuous wherever the denominator is not zero. A jump, a hole or a pole in the graph each violates one of the three conditions; it is a good exercise to say which one.",
          "Sums, products and compositions of continuous functions are again continuous, and so are quotients wherever the denominator is not zero. This is why continuity rarely has to be checked from the definition: it is enough to recognise how a function is built from simpler continuous pieces. Only at the special points, such as zeros of a denominator or the points where a piecewise definition switches formulas, does a careful check of the three conditions become necessary.",
        ],
      },
      {
        heading: "6.3 The intermediate value theorem",
        paragraphs: [
          "If f is continuous on a closed interval [a, b] and f(a) and f(b) have different signs, then f has at least one zero between a and b. This is the intermediate value theorem in the form that is most useful in practice. It guarantees that the equation f(x) = 0 has a solution even when no formula for it is known.",
          "The theorem also leads to the bisection method for finding such a zero. Compute f at the midpoint m of the interval. If f(m) has the same sign as f(a), the zero lies in [m, b], otherwise in [a, m]. Each step halves the length of the interval, so after ten steps the zero is known up to a thousandth of the original interval length. The method is slow compared with Newton's method, but it never fails as long as the function is continuous and the signs at the endpoints differ. For example x^3 + x - 1 is negative at 0 and positive at 1, so it has a zero in between, near 0.68.",
        ],
      },
    ],
  },
  {
    key: "p7",
    sections: [
      {
        heading: "7.1 Newton's method",
        paragraphs: [
          "Newton's method uses the tangent to approximate a zero of a differentiable function f. Start with a guess x0. The tangent at x0 meets the x-axis at x1 = x0 - f(x0)/f'(x0), which is usually much closer to the zero. Repeating the step gives the iteration x_(n+1) = x_n - f(x_n)/f'(x_n). For f(x) = x^2 - 2 and x0 = 1 the first iterates are 1.5, 1.41667 and 1.41422, already very close to sqrt(2). Near a simple zero the number of correct digits roughly doubles with every step. The method can fail if f'(x_n) is zero or very small, because the tangent is then almost horizontal and the next point lies far away.",
          "In practice you stop the iteration when two consecutive values agree to the required number of digits, or when |f(x_n)| is small enough. A good starting value matters: plotting the function first, or using a few bisection steps to find a short interval containing the zero, often prevents the method from jumping to a different zero or diverging.",
        ],
      },
      {
        heading: "7.2 Optimization problems",
        paragraphs: [
          "Many applied problems ask for the largest or smallest value of a quantity. The typical procedure is to write the quantity as a function of one variable, find the points where its derivative is zero, and compare the values there with the values at the boundary of the allowed interval. A classic example: a farmer has 40 metres of fence and wants to enclose a rectangular field with the largest possible area. With side lengths x and y we have 2x + 2y = 40, so y = 20 - x and the area is A(x) = x(20 - x) = 20x - x^2 for x between 0 and 20. The derivative A'(x) = 20 - 2x is zero at x = 10, and A''(x) = -2 < 0, so this is a maximum. The best field is the square with side 10 metres and area 100 square metres.",
          "Two points deserve attention in every optimization problem. First, the allowed interval must be stated, because the extreme value can also lie at the boundary, where the derivative does not need to be zero. Second, the answer should be checked against the question: a negative length or a time before the start of the process cannot be the solution, even if it makes the derivative zero.",
        ],
      },
      {
        heading: "7.3 L'Hospital's rule",
        paragraphs: [
          "Limits of the form 0/0 or infinity/infinity can often be computed with derivatives. If f(a) = g(a) = 0 and the limit of f'(x)/g'(x) as x approaches a exists, then the limit of f(x)/g(x) is the same. For example the limit of sin(x)/x as x approaches 0 equals the limit of cos(x)/1, which is 1. The rule may only be applied when the quotient really has one of these indeterminate forms; applying it to an ordinary quotient gives wrong results. Sometimes the rule has to be applied twice before the limit can be read off.",
        ],
      },
    ],
  },
];
