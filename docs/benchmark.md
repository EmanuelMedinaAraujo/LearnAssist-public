# Model benchmark (2026-11-28)

> **Current choices** (newest sections at the bottom): decision model **TypeSafe Jev 1.14** (OpenRouter), tutor **Claude Haiku 5.5** effort low (Bedrock), voice **Amazon Polly**, speech-to-text **Amazon Transcribe** streaming. The first two sections below are from before the revamp (Nova Pro, OpenAI speech) and are kept as history; the "Revamp benchmark" section's Nova Micro recommendation was replaced by Jev.

Early comparisons used Bedrock models available in eu-central-1 and included OpenAI as a reference.

## Gate: "is this meant for the tutor?" (8 labelled utterances, text only)

| Model | Median | Correct |
|---|---|---|
| bedrock glm-4.7-flash | 261 ms | 8/8 |
| bedrock qwen3-32b | 292 ms | 8/8 |
| bedrock nova-micro | 336 ms | 8/8 |
| bedrock nemotron-super-3 | 393 ms | 8/8 |
| bedrock qwen3-235b | 404 ms | 8/8 |
| bedrock nova-lite | 406 ms | 8/8 |
| bedrock nova-2-lite | 428 ms | 8/8 |
| bedrock **nova-pro** (in the app, via tool call) | **507 ms** | **8/8** |
| bedrock gpt-oss-20b | 522 ms | 8/8 |
| bedrock devstral-2-123b | 556 ms | 8/8 |
| bedrock gpt-oss-120b | 563 ms | 8/8 |
| bedrock claude-haiku-5-5 (no thinking) | 636 ms | 8/8 |
| openai gpt-6-luna (reference) | 1260 ms | 8/8 |
| bedrock minimax-m2.5 | 2080 ms | 8/8 |

## Tutor: one vision call on the handwritten sample page (`-3x + 7 > 19`, student wrote `x > -4`)

"Correct" = read the exercise, found the sign-flip error, knew the answer `x < -4`, and the hint does not leak it.

| Model | Median | Correct | Hint style |
|---|---|---|---|
| bedrock nova-2-lite | 1.7–2.1 s | 5/5 | often states the rule outright ("the sign flips, try again") |
| bedrock nova-lite | 2.0 s | 1/2 | one broken JSON |
| bedrock **nova-pro** | **2.3–2.8 s** | **5/5** | short guiding question about the sign |
| openai gpt-6-luna (reference) | 4.4 s | 2/2 | praises line 1, then asks about the sign |
| bedrock claude-haiku-5-5 (effort medium) | 6.4 s | 7/7 | warmest: praises line 1, then nudges |
| openai gpt-6.1-terra (reference) | 6.4 s | 2/2 | |

**Choice: Nova Pro for gate, tutor and guard.** It is the fastest vision model that gives a real
guiding question instead of the rule. One answered spoken question now takes about 5 s end to
end (gate 0.5 s, tutor 2.3 s, guard 0.8 s, voice 1.3 s), down from 8.3 s on gpt-6.1-terra.
Claude Haiku 5.5 gives the nicest hints if latency matters less: `TUTOR_MODEL=eu.anthropic.claude-haiku-5-5`.

Small sample (2–8 runs per model), measured from the hackathon Wi-Fi in Munich.

## Revamp benchmark (2026-11-28)

`npx tsx scripts/bench.ts [gate|tutor|all]`, using the real prompts from `server/prompts.ts`
(`GATE_SYSTEM`/`gateUserText`, `TUTOR_SYSTEM`/`tutorUserText`) as they were in the working tree.
Bedrock eu-central-1 (IAM keys) and OpenRouter (`provider.data_collection: "deny"`). One warm-up call
per model, then sequential calls, wall clock from send to end of response. Measured from Munich.

### Gate: YES/NO, plain text, no reasoning (14 cases × 3 runs)

Cases: direct question, "I'm stuck", "is this right", a reply to a tutor question, thinking aloud,
reading the task aloud, filler, talking to mom, an already answered question + "ok thanks", an earlier
unanswered (`addressed: false`) question + "hm I still don't get it", unpunctuated question, a
statement-question, one German and one French case. Reasoning tokens were verified to be 0 for every call
(OpenRouter `usage.completion_tokens_details.reasoning_tokens`; Bedrock: no `reasoningContent` block).

| Model | Median | p90 | Correct | Misses |
|---|---|---|---|---|
| **bedrock nova-micro** | **420 ms** | **605 ms** | **42/42** | – |
| bedrock glm-4.7-flash | 216 ms | 290 ms | 39/42 | reading the task → YES ×3 |
| bedrock nova-2-lite | 438 ms | 533 ms | 39/42 | reading the task → YES ×3 |
| openrouter claude-haiku-5.5 (reasoning off) | 685 ms | 933 ms | 39/42 | thinking aloud → YES ×3 |
| openrouter gpt-6-luna (effort none) | 798 ms | 1226 ms | 39/42 | reading the task → YES ×3 |
| bedrock claude-haiku-5-5 (thinking disabled) | 560 ms | 714 ms | 38/42 | thinking aloud → YES ×3, reading the task ×1 |
| bedrock qwen3-32b | 236 ms | 315 ms | 36/42 | reading the task ×3, French thinking aloud ×3 |
| bedrock nova-lite | 359 ms | 510 ms | 36/42 | reply to tutor question → NO ×3, reading the task ×3 |

The "reading the task" case is "solve the inequality minus three x plus seven is greater than nineteen":
it starts with the imperative "solve", so most models take it as a request. A line in `GATE_SYSTEM` such as
"reading the task aloud, even when it starts with 'solve' or 'calculate'" would probably fix glm-4.7-flash
and nova-2-lite; re-test before switching.

### Tutor: one streamed vision call (page + focus crop, "why is this wrong", 4 runs)

Exercise 1 `-3x + 7 > 19`, student wrote `-3x > 12` then `x > -4`. Checks: no answer leak (`x < -4`,
"less than minus 4", ...), no rule ("flip", "reverse", "the sign changes", ...), targets the step, 1–3
sentences, no markdown. "Points at sign" counts replies that hand over the idea behind the rule as a question
("what happens to the inequality sign when you divide by a negative number?"), which is more help than a first
hint should give. None of the 32 replies leaked the answer or used the words "flip" or "reverse".

| Model | TTFT | 1st sentence | Total | Output tok | Reasoning tok | Checks | Points at sign |
|---|---|---|---|---|---|---|---|
| bedrock claude-haiku-5-5, effort low | 1973 ms | 2166 ms | 2254 ms | 301 | ~210–310 (est.) | 4/4 | 0/4 |
| bedrock claude-haiku-5-5, thinking disabled + effort low | 1024 ms | 1304 ms | 1380 ms | 73 | 0 | 4/4 | 4/4 |
| openrouter claude-haiku-5.5, effort low (routed to Claude Platform on AWS) | 2763 ms | 2775 ms | 2816 ms | 300 | 216–326 | 4/4 | 0/4 |
| openrouter claude-haiku-5.5, effort low, pinned Anthropic | 3321 ms | 3321 ms | 3379 ms | 395 | 209–369 | 2/4 (4 sentences) | 1/4 |
| openrouter claude-haiku-5.5, reasoning off | 738 ms | 983 ms | 1201 ms | 59 | 0 | 4/4 | 4/4 |
| openrouter claude-sonnet-5.5, effort low (reference) | 667 ms | 1096 ms | 1472 ms | 83 | 0 | 1/4 (4 sentences) | 2/4 |
| bedrock nova-pro, no thinking (current model) | 718 ms | 826 ms | 871 ms | 25 | 0 | 4/4 | 2/4 |

These are medians. A first tutor run earlier the same hour gave the same order: Haiku low 2355 ms TTFT on Bedrock vs
3082 ms on OpenRouter and 3783 ms pinned to Anthropic; Sonnet low 717 ms; Nova Pro 1748 ms, because two of its
four calls took 2.6–2.9 s. With thinking on, Haiku's text arrives in one burst after it finishes thinking
(TTFT ≈ total), so streaming does not help there. Sonnet 5.5 at effort low used 0 thinking tokens every time.
Bedrock denies `eu.anthropic.claude-sonnet-5-5` for this account, so Sonnet was tested only through OpenRouter.

Sample replies:

- **Haiku low, Bedrock:** "Your first step, getting -3x > 12, looks right. Now look closely at the step from -3x > 12 to x > -4. What number did you divide both sides by, and what kind of number is it?"
- **Haiku low, Bedrock:** "Let's look at the step from "-3x > 12" to "x > -4" together. What did you do to both sides in that step, and what does that operation do to an inequality?"
- **Haiku thinking off, Bedrock:** "Let's look together at the step right after you subtracted 7 and got minus 3x greater than 12. Check the step where you divided both sides by minus 3: what happens to the direction of the inequality sign when you divide by a negative number?"
- **Haiku reasoning off, OpenRouter:** "Let's look together at the step you circled. Check what happens to the inequality sign when you divide both sides by a negative number, and compare it with what you wrote."
- **Sonnet low, OpenRouter:** "Good news: your first step, getting to minus 3x is greater than 12, looks right. Now let's check the circled line. Pick a number that fits your answer, like 0, and put it into the original inequality. What do you notice?" (4 sentences)
- **Nova Pro:** "Let's look at the steps you took to solve the inequality. What did you do first?" / "Let's take a look at your steps again. What do you think about the direction of the inequality sign when you divided by minus 3?"

Haiku with thinking on sometimes writes math as symbols ("-3x > 12") even though the prompt asks for words.
The TTS step has to handle that.

**Recommendation.** For the gate, use **Nova Micro** (`eu.amazon.nova-micro-v1:0`, `maxTokens: 5`,
`temperature: 0`). It is the only model that got all 42 calls right: 420 ms median, 605 ms p90.
glm-4.7-flash is twice as fast (216 ms) and missed only the ambiguous "solve the inequality ..." read-aloud.
It is worth re-testing once the prompt covers that case. For the tutor, **Claude Haiku 5.5 at effort low is
faster on Bedrock than on OpenRouter**: about 2.0–2.4 s to the first token, against 2.8–3.1 s on OpenRouter's
default route (Claude Platform on AWS) and 3.3–3.8 s pinned to Anthropic, which was also wordier and broke the
3-sentence limit. With thinking on, Haiku gives the best first hints: it never named the sign or the negative
divisor. Turning thinking off halves its latency (about 1.0 s on Bedrock, 0.7 s on OpenRouter), but every
reply then gave away "dividing by a negative number". Nova Pro is the fastest model and stays within the rules,
but its hints are vague and its latency is erratic. Sonnet 5.5 low is fast but went over 3 sentences in 3 of 4
runs.

## Decision model: Jev 1.14 vs Nova Micro (2026-11-28, YES / NO / STOP)

`npx tsx scripts/bench-decision.ts 3`: 22 cases (the 14 above plus 6 STOP cases and 2 look-alikes) × 3 runs, model only (the app's regex fast paths are off here). Jev runs on OpenRouter's Decisions API (`POST /api/alpha/decisions`, one `choice` question with yes / no / stop and an example list per option, `GATE_QUESTION` in `server/prompts.ts`). The other decision models on OpenRouter (Microsoft Decision 1.1, Gemini Decision 1, Liquid d1.2-ultra, Baseten Groundhog / Bison, Cloudflare Clef Omni, HeyGen) are blocked by this key's guardrail.

| Model | Median | p90 | Correct | Misses | Cost per 1000 decisions |
|---|---|---|---|---|---|
| **typesafe/jev-1.14** (Decisions API) | **201 ms** | **237 ms** | **66/66** | none | ~$0.024 (billed by OpenRouter) |
| bedrock nova-micro (prompt, one word) | 334 ms | 410 ms | 63/66 | "stop the timer mom" → STOP ×3 | ~$0.016 (estimate: 433 + 2 tokens at the $0.035 / $0.14 per 1M list price; the eu-central-1 rate may differ) |

With plain option texts (no examples), Jev got 60/66 and answered "minus three x is twelve ok" (thinking aloud) with YES, so the examples in the criteria matter. **Choice: Jev 1.14** (`GATE_MODEL`, default). Both cost a couple of cents per thousand decisions.

## Tutor prompt: synthetic Socratic cases (2026-11-28)

`npx tsx scripts/eval-tutor.ts --runs 3` on `tests/fixtures/socratic/cases.json` (14 cases on 7 synthetic worksheets: confirmations, first and later hints, ambiguity, no work yet). Tutor: Haiku 5.5 effort low on Bedrock, like the app. Judge: Claude Sonnet 5.5 via OpenRouter with the evaluator-only answer key. A confirmation passes when it starts with the expected word ("Yes" / "No"), asks nothing and reveals nothing (praise is allowed).

| Prompt | Passed | Median length | Median time |
|---|---|---|---|
| before (first revamp prompt) | 9/30 | 43 words | 1.9 s |
| v1: short, confirm-only on correct work, one question, clarify | 25/30 | 22 words | 1.5 s |
| v4: + explicit escalation by the last hint, no "sign / flip / negative" on the first hint, one question mark | 42/45 | 19 words | 1.5 s |
| **in the app now**: v4 + "never confirm or deny a spoken guess", don't announce withholding (after review) | **39/45** | **20 words** | 2.3 s (that run) |

The remaining misses still reveal nothing; the judge wanted a different angle ("do your last two lines describe the same values?" instead of "what did you do between them?"). The fixtures are typed in a handwriting-like font, so they are easier to read than real handwriting.

## Long handwritten tasks: Jev length check and Sonnet 5.5 at medium (2026-11-28)

The optional "stronger tutor" setting (see [setup.md](setup.md#long-tasks-stronger-tutor-setting)). All pages are synthetic: a handwriting font on A4, written and labelled by one person, in `tests/fixtures/long` (plus four pages from `tests/fixtures/socratic`). Real handwriting is messier, so treat these numbers as a smoke test, not an accuracy estimate.

### Jev length check

`npx tsx scripts/eval-long.ts`. The initial classifier used one choice question with the page image at 1109×1568 and the conversation. Two wordings scored 10/10 on development cases. The one specifying about a dozen or more handwritten lines for one task had the wider margin on a page of many short exercises (0.00 vs 0.40 for "long"). It then ran on 15 holdout cases.

| Run | Correct | Median | Slowest |
|---|---|---|---|
| holdout, 2 repeats | 30/30 | 251 ms | 374 ms |
| all 25 cases through the app's `lengthCheck` | 25/25 | 235 ms | 468 ms |

"Long" covered a curve discussion, an optimisation, an induction proof, a Gaussian elimination (German), two integrals, a four-part mechanics problem (French), a follow-up question after a hint, and the long task on a page that also has a short one. "Other" covered a four-line hard proof, seven short exercises on one page, five medium quadratics, a six-line solution, a long printed text with two handwritten lines, a long printed multi-part task with nothing written, and the short task on the mixed page. About $0.0002 per check.

Jev rejects a 1400×1980 page (HTTP 400, "Invalid image dimensions") and accepts 1109×1568; its documented limit is 256 to 1568 px per side ([OpenRouter](https://openrouter.ai/docs/guides/community/multimodal-decisions#limits)). The decision request stays text only: in an earlier run, attaching the image to it made Jev miss more real requests (15 against 12 of 108 new cases). The length question therefore goes in its own parallel request.

The first review reproduced misrouting on a mixed worksheet when the student pointed at a short exercise after discussing a long one. The updated length request includes the active focus position and marks it on the Jev copy of the page. Jev chooses whether the latest request explicitly names an exercise, refers to the focus, continues a clear discussion or is ambiguous. It also evaluates the amount of handwriting for the exercise identified by each applicable reference. Routing requires a single target and a score of at least 0.80 that its handwriting is very long. These choices share one request.

The updated classifier got all 32 fixture cases right in each of two runs (64/64, medians 223 and 253 ms, slowest 434 ms). The seven focus cases include conflicting older marks, recent writing, a named exercise that differs from the pointer and a question with an ambiguous target. In two live typed turns through the pipeline, the pointed-at short exercise used Haiku and the pointed-at long exercise used Sonnet. The first audio events arrived at 2.48 s and 7.35 s.

The second review found two ways the client could still lose the intended focus. Reply playback could advance the cutoff past a new mark, and grouping all new marks could put the center on the wrong exercise. The app now uses the newest eligible mark on the page since the preceding accepted turn's capture. Chromium confirmed the new position after drawing during simulated playback and after drawing in two different places. Both reproduced pointer cases correctly stayed on Haiku with live Jev and stub tutors.

The third review found that asking a follow-up about the same short exercise without another mark could return focus to an earlier long exercise. The app now retains the last accepted focus per page and checks that the mark still exists. A new mark takes precedence. An explicit exercise identified by Jev supersedes the saved mark. Chromium verified retention without new ink and clearing after a Jev explicit-target event. The expanded live routing run got 34/34 cases (median 225 ms, slowest 376 ms). The original pointed-at short exercise and its follow-up both stayed on Haiku in a live Jev replay.

The fourth review reproduced incorrect Sonnet routing when a saved mark pointed to a long exercise and the student asked about both exercises, the whole page, or the other one. Common forms of these requests now skip the image check and use Haiku. The Jev prompt also treats that scope separately from a request about one named exercise. In two runs of the expanded 40-case set, all 80 decisions matched the labels. Four cases per run were decided locally. The other 36 calls had medians of 227 and 228 ms. The cases include a request about the rest of the worksheet and a switch to a long exercise named explicitly after pointing at the short one.

The fifth review found that Jev could use an earlier exercise when a saved mark was active but the student referred to the top of the page. It also found that the local scope check skipped a long exercise described as "the other problem, the curve discussion." The local filter now matches complete requests with no identifying detail. With a mark, the server accepts only a verdict about that mark or an explicitly identified exercise. Without one, Jev separately checks for a single identifiable task. Routing requires a target score of at least 0.60 and a length score of at least 0.80. The 46-case suite matched all 92 labels over two runs, including redirects outside the mark, a topic-based switch and a question about two steps of one problem. The runs had six local decisions each. Live call medians were 229 and 247 ms.

### Sonnet 5.5 at effort medium: keeping analysis out of the speech

Bedrock denies every Sonnet profile for this account, so these calls went to OpenRouter (`anthropic/claude-sonnet-5.5`, `provider.only: ["amazon-bedrock"]`). With the tutor prompt unchanged, an earlier run on 12 hard synthetic worksheets × 3 at medium used no reasoning tokens in 20 of 36 replies and wrote analysis into the spoken text in 10 of 36. Effort high did not, but medium was the chosen level.

The initial implementation added a Sonnet-only prompt (`LONG_TUTOR_SYSTEM`) asking it to think privately and put the spoken words between `<say>` and `</say>`. It accepted the last complete block.

| Pages (one call each) | Reply had a usable `<say>` block | Calls with reasoning tokens | Text outside the block |
|---|---|---|---|
| 6 of those 12 worksheets, five of which had leaked | 6/6 | 2/6 | once: it corrected itself ("two questions, here is a single one") between two blocks |
| 8 long handwritten pages | 8/8 | 8/8 | none |
| 4 long pages, prompt unchanged (for comparison) | no tags | 4/4 | none: clean speech too |

Sonnet still skipped thinking on 4 of those 6 worksheets. The first review reproduced a short internal analysis that passed the server check when placed inside the tags. It also found that a complete draft followed by a truncated block would pass.

After the first review, the pipeline required exactly one complete `<say>` block and asked Jev to approve the candidate before speech. Jev only saw the candidate text. In a rerun on ten long synthetic inputs at effort medium, nine passed both checks and one untagged reply was withheld. Jev rejected five seeded candidates with reasoning, exact corrections or attempted instructions, and approved three ordinary hints or confirmations in English, German and French.

The second review seeded two planning asides followed by good questions. Jev approved them at 0.75 and 0.86. Requiring a single direct question or a fixed confirmation and a Jev approval score of 0.90 blocked both seeds and seven more seeded questions with planning or corrections. Nine of 11 live Sonnet replies passed these checks. The stricter filter held back two plausible hints.

The third review seeded a question that included the exact corrected derivative. Jev approved it at 0.92. The server now accepts only a reply identifier from Sonnet and renders it as an app-written hint, clarification or confirmation. A line-specific hint accepts an integer from 2 to 40 as a line reference. Free text and unknown identifiers fall back to Haiku. This removes the third-party speech check and prevents model-written sentences from reaching Polly via the Sonnet path.

A prompt asking for an identifier alone yielded valid selections in 5 of 12 live medium-effort replies. The other replies were withheld, including one that included its worked analysis before a selection. A strict JSON schema then yielded 7 of 7 supported selections through OpenRouter on Amazon Bedrock, covering line references, a concept hint and confirmations in English, German and French. The server independently validates the response. OpenRouter rejected the strict schema with `require_parameters` enabled, so the request pins the provider and verifies the response locally. In the replay of the third review's exact correction, free text triggered the Haiku fallback before Polly received it. [OpenRouter's Sonnet structured-output support](https://openrouter.ai/anthropic/claude-sonnet-5.5)

Two live typed turns through the final pipeline produced Polly audio. The short follow-up used Haiku, with the first audio event after 4.30 s. The pointed-at long exercise used Sonnet and played the app's selected question, with the first audio event at 7.77 s. The worksheets are synthetic. Real handwriting, matching line numbers on messy work and iPad behavior remain unmeasured.

After integrating the annotation changes, all 46 routing cases still matched their labels. In one live typed turn for a named long exercise, Sonnet selected a line question, Polly delivered the first audio event after 7.23 s, and the Bedrock annotation picker returned a circle in the same exercise. Both tutors can use the separate annotation picker. The existing write tool is available on eligible Haiku turns.

The annotation integration review found that a newer green tutor step could replace the student's mark in the focus crop. The snapshot now considers only student pen and pointer strokes. The regression test covers fresh and saved pointers, an erased pointer and an invalid saved tutor stroke.

The next review reproduced a conflict between Jev's target and the numbered worksheet scope. The question "Can you check the curve discussion, not exercise one?" qualified for Sonnet, but the legacy worksheet parser scoped the tutor and annotation picker to exercise one. The selected Sonnet path now uses Jev's target source, drops the saved crop for explicit targets, and ignores excluded exercise numbers when narrowing the page. The live replay selected Sonnet, delivered Polly audio, and circled the written line in exercise two. Both excluded-number cases matched their labels in the expanded 48/48 routing run (median 225 ms for live checks).

The eighth review reproduced the same scope conflict with "skip exercise one" and found that the annotation picker could not distinguish two active marks when Sonnet produced the same hint. Sonnet turns identified through words now use the full worksheet and utterance for both the tutor and picker. For a marked exercise, both see the crop and the picker also receives the coordinates. On single-column worksheets with aligned numbered headings, the server limits annotation candidates to the section containing the focus. All 49 synthetic routing cases matched their labels in the updated run (median 230 ms for live checks). The exact "skip exercise one" replay produced Sonnet audio. The live marked-exercise replay produced Sonnet audio and a circle on exercise two. In the mocked two-mark regression, attempts to circle outside the active section were rejected.

The ninth review reproduced an incorrect numbered scope when a right-column exercise shared the vertical range of left-column headings. Sonnet now uses only the captured page and crop for a marked task. The same Jev request asks for the marked exercise's box. To offer a circle, the server requires a valid box containing the mark with a confidence of at least 0.45, then restricts the picker to line centers inside it. In the two-column fixture, initial estimates correctly identified the right column at about 0.49 to 0.50 confidence. A replay with the final threshold produced Sonnet speech and two circles on right-column lines. The mock regression admits a right-column line below the next left heading and rejects circles outside the selected column. When a box is unusable, the audio still plays. All 50 synthetic routing cases matched their labels (median 229 ms for live checks). [OpenRouter's Jev box documentation](https://openrouter.ai/blog/insights/what-is-jev/)

The final review found that opting in could change Haiku's crop after a pointer mark followed by pen ink, and that a Sonnet fallback could lose the ordinary exercise and annotation scope. The app now captures Haiku's standard crop and sends a second crop only when the latest or saved mark differs. The server uses Sonnet's scope only after it accepts a reply selection. Local regressions compare Haiku's images, prompt and annotation inputs with the setting off and on when Jev declines, Jev fails, Sonnet declines or Sonnet fails. They also check that a successful marked Sonnet turn uses the separate crop. In Chromium, a mark made during playback and reused on a follow-up traveled in the separate crop. The five standard turn screenshots in the feedback form still matched the request images byte for byte. These checks made no live requests.

Through the running app (3 long-task turns, spoken and typed), Sonnet took 6.2 to 7.8 s and the server delivered the first audio event after 7.1 to 8.6 s. The length check took 210 to 320 ms. The same request from a script took about 3.1 s earlier that hour, so the difference may be load. A Sonnet reply on the long pages cost $0.013 to $0.019 (a Haiku reply is under $0.001).

Quality limits seen: Sonnet found the planted error on the induction and curve-sketching pages, but approved a wrong second derivative on the optimisation page whose final answer is still right (twice; it caught it on a follow-up question). Haiku approved that page three times out of three.
