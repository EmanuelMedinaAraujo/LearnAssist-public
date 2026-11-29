export type SketchKind = "convergent_sequence" | "area_under_curve";

export interface NotePage {
  key: string;
  heading: string;
  lines: string[];
  sketch?: { kind: SketchKind; shows: string };
}

export interface NoteSet {
  id: "H1" | "H2";
  file: string;
  lang: "en" | "de";
  pages: NotePage[];
}

export const NOTES: NoteSet[] = [
  {
    id: "H1",
    file: "H1-handwritten-notes-sequences-series.pdf",
    lang: "en",
    pages: [
      {
        key: "limits",
        heading: "Sequences & limits",
        lines: [
          "a_n = 1/n -> 0 for n -> infinity",
          "A sequence converges if its terms get arbitrarily close",
          "to one number, the limit.",
          "Ex: a_n = (2n+1)/n = 2 + 1/n -> 2",
          "Divergent: a_n = (-1)^n jumps between -1 and 1",
          "bounded + monotone => convergent (!)",
        ],
        sketch: { kind: "convergent_sequence", shows: "dots of a sequence getting closer and closer to a dashed horizontal line (the limit)" },
      },
      {
        key: "geometric",
        heading: "Geometric series",
        lines: [
          "1 + q + q^2 + q^3 + ... = 1/(1-q) if |q| < 1",
          "partial sum: s_n = (1 - q^(n+1)) / (1 - q)",
          "Ex: 1 + 1/2 + 1/4 + 1/8 + ... = 2",
          "|q| >= 1: the series diverges",
          "repeating decimals: 0.333... = 3/10 * 1/(1 - 1/10) = 1/3",
        ],
      },
      {
        key: "taylor",
        heading: "Taylor polynomial",
        lines: [
          "idea: approximate f near x0 by a polynomial",
          "T_n(x) = f(x0) + f'(x0)(x-x0) + f''(x0)/2! (x-x0)^2 + ...",
          "e^x ~ 1 + x + x^2/2 + x^3/6",
          "sin x ~ x - x^3/6 for small x",
          "good near x0, bad far away from x0",
        ],
      },
      {
        key: "ratio",
        heading: "Convergence tests",
        lines: [
          "ratio test: |a_(n+1) / a_n| -> L",
          "L < 1 converges, L > 1 diverges, L = 1 no decision",
          "harmonic series 1 + 1/2 + 1/3 + ... diverges!",
          "but 1 + 1/4 + 1/9 + ... (1/n^2) converges, = pi^2/6",
        ],
      },
    ],
  },
  {
    id: "H2",
    file: "H2-mitschrift-integralrechnung.pdf",
    lang: "de",
    pages: [
      {
        key: "stamm",
        heading: "Stammfunktion",
        lines: [
          "F ist Stammfunktion von f, wenn F' = f",
          "Bsp: f(x) = 2x -> F(x) = x^2 + C",
          "Die Konstante C nicht vergessen!",
          "Potenzregel: x^n -> x^(n+1) / (n+1) für n nicht -1",
          "1/x -> ln|x| + C",
        ],
      },
      {
        key: "flaeche",
        heading: "Bestimmtes Integral = Fläche",
        lines: [
          "Integral von a bis b über f(x) dx = F(b) - F(a)",
          "= Fläche zwischen Graph und x-Achse",
          "Teile unter der x-Achse zählen negativ!",
          "Bsp: Integral von 0 bis 2 über x^2 dx = 8/3",
        ],
        sketch: { kind: "area_under_curve", shows: "a curve above the x-axis with the region under it between a and b hatched" },
      },
      {
        key: "partiell",
        heading: "Partielle Integration",
        lines: [
          "Integral u v' dx = u v - Integral u' v dx",
          "gut für Produkte wie x · e^x",
          "Bsp: Integral x e^x dx = x e^x - e^x + C",
          "u so wählen, dass u' einfacher wird",
        ],
      },
      {
        key: "subst",
        heading: "Substitution",
        lines: [
          "innere Funktion ersetzen: t = g(x), dt = g'(x) dx",
          "Bsp: Integral 2x cos(x^2) dx, t = x^2 -> sin(x^2) + C",
          "Grenzen mit umrechnen!",
          "= Umkehrung der Kettenregel",
        ],
      },
    ],
  },
];
