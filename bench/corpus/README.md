# Benchmark corpus: Mathematics 1 lecture material

A synthetic but realistic first-year course for measuring how accurately the lecture-material
retrieval finds the right page (`bench/eval.ts`, see [docs/rag.md](../../docs/rag.md)).

## Contents (`pdf/`, generated)

| File | Pages | Language | Notes |
|---|---|---|---|
| `L1-linear-equations-inequalities.pdf` | 14 | en | figure p9 |
| `L2-funktionen-graphen.pdf` | 13 | **de** | figure p8 |
| `L3-quadratic-absolute-value.pdf` | 14 | en | figures p8, p13 |
| `L4-powers-exp-log.pdf` | 15 | en | figures p7, p12 |
| `L5-derivatives-monotonicity.pdf` | 15 | en | figures p4, p11 |
| `Script-Mathematics-1.pdf` | 7 | en | A4 lecture notes, 440-710 words/page, 3 subtopics per page |

- Slides: landscape 842x595, title + 2-4 bullet lines (plain-text formulas), footer "Mathematics 1, Lecture N", page number.
- 8 **figure slides**: only a title ("Figure 3" / "Abbildung 1") plus axis numbers (< 12 real words); the content is a vector drawing
  (number line with closed dot, line with slope triangle, downward parabola with vertex, V-shape, exponential curve, log curve, tangent, sign chart).
  What each one shows is in `content.ts` (`figure.shows`), since a text extractor cannot see it.
- Hard negatives on purpose: "sign" (inequalities vs. sign of f'), "interval" (interval notation vs. monotonicity intervals),
  "root" (quadratic roots vs. square / n-th roots), "test value" (checking an inequality vs. sign-chart test points), absolute value (L3 vs. differentiability of |x| in L5).

## Queries (`queries.json`, `queries.ts`)

88 queries, `{ id, q, lang: "en" | "de", gold: [{ source, page }], category }`, `page` 1-based, `source` = PDF file name,
1-2 gold pages (a hit on any counts).

| Category | n | What it tests |
|---|---|---|
| paraphrase | 11 | no key terms shared with the slide |
| keyword | 11 | shares the key terms |
| notation | 11 | formula / symbol queries, e.g. `f'(x) < 0`, `(-infinity, 3]` |
| crosslingual | 12 | German question -> English slide (6), English question -> German slide (6) |
| figure | 9 | asks about what a figure slide shows (text-only retrieval can't see it) |
| script | 12 | the answer is inside a dense script page |
| hardneg | 11 | a tempting wrong slide exists elsewhere |
| spoken | 11 | voice-transcript style ("um so like ...", "ähm ..."), 3 German |

Gold labels are written as slide keys (`"L1:neg"`, `"S:p4"`, `"H2:flaeche"`) in `queries.ts` and resolved from the deck order, so page numbers can't drift.

## Handwritten notes

Two sets of synthetic handwritten notes, rendered as scans: image-only PDF pages, no text layer.

| File | Pages | Content |
|---|---|---|
| `H1-handwritten-notes-sequences-series.pdf` | 4 | English: sequences and limits (with a sketch), geometric series, Taylor polynomial, convergence tests |
| `H2-mitschrift-integralrechnung.pdf` | 4 | German: Stammfunktion, bestimmtes Integral als Fläche (with a hatched-area sketch), partielle Integration, Substitution |

Content in `handwritten.ts`, rendering in `make-handwritten.ts`: the Caveat handwriting font (`fonts/Caveat.ttf`,
SIL Open Font License, `fonts/OFL.txt`) on ruled paper with a margin, every word slightly shifted, rotated and spaced,
ink pressure varying, hand-drawn sketches, the whole page a little crooked, scanner specks, JPEG. Deterministic
(seeded per page). 17 queries in the `handwritten` category (10 English, 7 German, one about a sketch). Caveat is
tidier than most real handwriting, so this checks that handwritten pages are read and found, not how well messy
handwriting is recognised.

## Use

```bash
npx tsx bench/corpus/make-corpus.ts            # writes bench/corpus/pdf/*.pdf and bench/corpus/queries.json
npx tsx bench/corpus/make-handwritten.ts <out> [<jpg-dir>]  # only the handwritten PDFs (and the page JPEGs to look at)
npx tsx bench/corpus/check-corpus.ts [--review] # regenerates + validates with server/rag/chunk.ts extractPages; --review prints each query with its gold text
```

```ts
import { QUERIES, type BenchQuery } from "./bench/corpus/queries.ts";
import { CORPUS_PDF_DIR, makeCorpus } from "./bench/corpus/make-corpus.ts";
import { DECKS, SCRIPT_FILE } from "./bench/corpus/content.ts"; // file names: DECKS.map(d => d.file), SCRIPT_FILE
```
