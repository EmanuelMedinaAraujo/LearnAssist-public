# How it works

Back to the [README](../README.md).

```
iPad Safari
  pdf.js render + ink canvas (perfect-freehand)
  mic (always on): voice-activity detection; while speech is detected, 16 kHz PCM is streamed
  over the WebSocket /api/listen (with 0.4 s pre-roll). 0.65 s of silence = end of speech →
  "end" + page snapshot (full page JPEG + zoomed crop of what was written last) + history
        │  WebSocket: start · PCM frames · end   ⇄   turn events (tagged with the turn number)
        ▼
Hono API (server/listen.ts, server/pipeline.ts)
  0. speech-to-text  Amazon Transcribe streaming, fed while the student talks; at "end" its
                     segments are joined (final ~0.1 s after end of speech)
  1. decision        Jev 1.14 (OpenRouter Decisions API), YES / NO / STOP, sees the conversation:
                     "is there something new for the tutor?" STOP drops every reply still playing
                     or coming. Only filler (no) and a sentence that starts with a stop command
                     (stop) are decided without it. Probable questions start step 3 in parallel
                     (aborted on no / stop). A yes cancels any older reply still in flight.
  2. acknowledgement plays a short, cached Polly clip ("Let me take a look."). Each language and voice pair cycles through its full phrase list in order.
  3. tutor           ONE vision call, Claude Haiku 5.5 (effort low), screenshot + crop + history
                     → plain spoken text, streamed (it may also write a step, see "Drawing on
                     the page")
                     Long-task setting on: Jev also sees the page (asked next to step 1); for a
                     very long handwritten task Claude Sonnet 5.5 (effort medium) answers instead.
                     Sonnet selects an app-written reply for speech.
                      With a lecture folder chosen, the transcript is first searched in it
                      (Cohere embedding → 20 nearest chunks → Cohere Rerank → top 3, ~300 ms);
                      passages that fit go into the Haiku prompt, and a clearly fitting best one is
                      sent as "sources" (card under the reply → page viewer)
  4. voice           each finished sentence → Polly (math symbols turned into words) → mp3,
                     sent in order; clips play back to back. Talking over the tutor (barge-in)
                     stops the voice and that turn.
  5. pointer         a second, small Haiku call (no thinking) reads the finished reply and the
                     lines on the page and picks what to circle
```

The client keeps the conversation: what the student said (with `addressed: false` when the decision was no) and what the tutor said, **as heard**: if the student talked over it, only the part that played is kept, marked `interrupted`. Both models see it on every turn.

## Drawing on the page
With each turn the iPad sends the lines on the page with IDs and boxes on a 0 to 1000 scale. These include printed PDF text (`P1`…), grouped pen strokes (`W1`…), and earlier tutor steps (`T1`…). Both drawing tools use those IDs. A reference like “the middle term” requires a smaller target within the handwritten line. The client fits the circle around the selected strokes, adjusts its padding near other symbols, and skips the mark if it cannot enclose the target cleanly.

| Tool | Called by | Effect |
|---|---|---|
| `point_at_line(line, target?)` | the pointer call, after the reply text is finished (`server/pointer.ts`, about 1 s) | a red laser pointer that circles the line or term on the page captured for that turn. Scrolling moves the circle with the worksheet. At most two per reply. |
| `write_next_step(after, text)` | the tutor itself, only offered after 3 hints in a row, at effort `medium` | one line of math written below or beside line `after` within the same numbered exercise; whole-number exponents the model sends as `10^6` are written as 10⁶ |

With Reduce Motion enabled, the circle appears immediately and fades evenly.

The tutor starts speaking as soon as its first sentence is ready. A separate call reads the finished reply and picks what to circle. Keeping the pointer tool separate improved hint accuracy in evaluation. If that call fails, the spoken reply is unaffected.

The pointer can mark a line from either tutor's spoken reply. The write tool is offered on eligible Haiku turns. Sonnet's long-task replies use the app's spoken hints and confirmations.

**Three tries** is counted in code from consecutive tutor replies containing a question. A confirmation, a written step, or a change to a different named exercise resets the count. Only after three hints does the tutor get the write tool, the line list and a note; it still decides whether the student is stuck on the same exercise. If it calls the tool without saying anything, the server returns a tool result and it gets another round to speak (`server/models/bedrock.ts`). Talking over the tutor before the reply plays drops the drawing.

The client groups stacked fractions by the ink above and below the fraction bar. On a worksheet with numbered headings in its PDF text layer, the next heading limits the space available for a written step. If that space is full, the tutor still says the step aloud. On scanned PDFs the pointer and writing tool use handwritten lines. A written step is only as correct as the model. That it stops short of the final answer is also only an instruction to the model.

When the student names an exercise and the PDF has a single column of numbered headings, both drawing tools accept only lines in that exercise's section. If its heading is missing from the captured page, drawing is skipped. A correction like “I meant 3” after asking about exercise 2 selects exercise 3. An explicit exercise also takes priority over the automatic close-up of recent handwriting. If the student's transcript leaves the number unclear, the laser uses the exercise named in the current tutor reply.

## Latency
`npm run smoke -- 3` (median ms after the iPad's end-of-speech message, i.e. add the 0.65 s silence):

| | ms |
|---|---|
| transcript final | ~100 to 200 (sometimes ~800) |
| student hears the acknowledgement (after the decision) | ~300 to 400 |
| first sentence of the reply written | ~2 600 to 3 300 |
| first sentence plays | ~3 400 to 4 000 |

The rest is Haiku's thinking (it arrives in one burst after it) plus Polly (generative ~0.6–1 s per sentence, neural ~0.3 s). Replies from the long-task tutor are slower: the first sentence came after 6.5 to 8 s in three live turns.

Removed in the revamp, on purpose (keep it simple first): the answer guard and code-enforced hint levels (the hint wording is prompting only), roast mode, mock mode, OpenAI, and every fallback.

## Repo layout
```
server/      Hono API: listen (WebSocket), pipeline (decision → tutor → voice), prompts, fast paths,
             transcribe (Transcribe streaming), polly (voices + speech), aws (credentials + clients)
server/models/  decision model (Jev / Bedrock), Bedrock Converse / ConverseStream, long-task check and tutor (OpenRouter)
server/rag/  lecture material: folders, upload + indexing, search, AI subtitles (SQLite in data/, files in S3, embeddings in S3 Vectors)
tests/       pipeline with fake models, history, mic, reply bubble; fixtures/socratic (tutor eval cases), fixtures/long (length check cases)
shared/      types shared by client and server
src/         React app: doc/ (pdf, ink, export, snapshot), voice/ (mic, socket, player), tutor/, components/
scripts/     smoke (live end-to-end), benchmarks, tutor eval, sample worksheet and icon generators,
             export test
bench/       lecture-material retrieval eval: generated corpus (bench/corpus) and bench/eval.ts
docs/        brainstorm, benchmark, sponsor challenge briefs, lecture material (rag.md)
```

## Code style
No code comments (see [AGENTS.md](../AGENTS.md)): they go stale too fast. Explanations belong in the README or `docs/`.

> ⚠️ Never commit API keys or AWS credentials. Use `.env` (git-ignored).
