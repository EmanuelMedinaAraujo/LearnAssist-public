# LearnAssist

**An always-on AI tutor that sees what you're pointing at and helps you think, without giving away the answer.**

Built at **HackaTUM 2026** for the Reply AI on Campus and IMC Tech for Good tracks.

> **This is a snapshot from the end of HackaTUM 2026.** LearnAssist is still being developed in a private repository. This snapshot does not get the newer features and fixes.

## Idea
Asking an AI for homework help today means stopping, writing a prompt, pasting it into a chatbot, and getting the full solution back. LearnAssist removes the prompt and the spoiler:

- 📄 **Import your worksheet PDF**, write on it with Apple Pencil, **export** it again with your ink. The page button inserts a blank grid page right after the page you are looking at, for scratch work; it is exported in place. The delete button removes the page you are looking at (worksheet or blank) together with its ink and stops a tutor reply about it; undo brings the page back (adding a page is not an undo step). "Looking at" means the page showing the most of itself; among equals, the one you last touched. Every question you ask sends the tutor the page you are looking at, whatever its number. Export edits a copy of your PDF in place, so outlines, links and form fields stay; a deleted page is no longer shown, but its printed content can remain inside the file.
- 🎙️ **Always listening.** Just ask out loud. Your voice is streamed to Amazon Transcribe while you talk; a decision model that sees the whole conversation decides whether there is something new for the tutor, and the tutor answers by voice (Amazon Polly, voice selectable in Settings).
- 🧭 **Socratic mentor, never the answer or the rule:** short questions (about 20 words) that get a little more specific each time you're stuck (where to look → the idea → try it yourself). Correct written work is just confirmed ("Yes, that's all correct. Nice work!"). Prompting only, no rewrite pass.
- 🖍️ **Points at your work:** when the tutor refers to a line or a handwritten term, a bright red laser pointer traces around it. The glowing trail fades in drawing order, disappears within about six seconds, and stays out of the exported PDF.
- ✍️ **Unstuck after three tries:** after three guiding questions in a row without getting there, the tutor writes the one next step in green under your work. If that step would be the final answer, it writes the expression with your values and leaves the calculation to you. It is part of the page: erase or undo it like your own ink, and it is in the exported PDF.
- 💬 **Read along:** the reply appears in a bubble under the mic while it is spoken; a newer reply replaces it, the × closes it. The button next to the mic opens the whole conversation.
- ✨ **Thinking glow:** once the decision model says yes, a light runs around the worksheet page until the reply appears.
- 🐘 **Stronger tutor for long work (setting, off by default):** when the task you ask about has a very long handwritten solution, Claude Sonnet 5.5 answers instead of Haiku. See [Long tasks](#long-tasks-stronger-tutor-setting).
- 🗣️ **Talk over it, or say "stop":** the tutor stops, and the conversation history keeps only what you actually heard, marked as interrupted.
- 📚 **Your lecture, not the internet:** upload lecture slides and scripts into course folders (the open-book button). Each folder gets a short AI subtitle about its contents. Slides, scripts and scanned or handwritten notes all work: pages without a text layer are read by a vision model. Pick the folder the tutor should use: every question then pulls the most relevant slides from it, and the tutor talks the way your lecture does. When one slide clearly fits, a card under the reply bubble ("From your lecture · tap to read") opens that page of the original PDF in a large viewer, where you can page through the document. Details: [docs/rag.md](docs/rag.md).

See [docs/benchmark.md](docs/benchmark.md) for the model choice.

## Run locally

You need an up-to-date Node.js 22 release, npm, an AWS account with access to the services below, and an OpenRouter API key for the default decision model. The app uses the AWS credential provider chain by default. If you use the app-specific AWS variables instead, put your own credentials in `.env`. Keep this file local.

```bash
npm ci
cp .env.example .env
```

Set `OPENROUTER_API_KEY` in `.env`. Set `AWS_REGION` to the region where your AWS services are configured. The default tutor uses the EU Bedrock inference profile listed below. The AWS identity running the server needs permission to invoke the configured Bedrock models, stream Amazon Transcribe, and list and synthesize Amazon Polly voices. Set `RAG_BUCKET` only if you want lecture uploads and search. See [lecture storage setup](docs/rag.md#storage).

```bash
HTTPS=1 npm run dev
```

Open `https://localhost:5173`, or open `https://<laptop-ip>:5173` on an iPad on the same network. Accept the local development certificate, tap **Sample**, and enable the mic.

### Environment variables
| Variable | Default | What |
|---|---|---|
| `AMAZON_ACCESS_KEY`, `AMAZON_ACCESS_SECRET_KEY` | none (then the default AWS chain, e.g. the ECS task role) | optional override for the AWS credential chain |
| `AWS_REGION` | `eu-central-1` | AWS region for speech and storage, and the source region for Bedrock |
| `OPENROUTER_API_KEY` | none (required for the default decision model) | Jev, the decision model; with the long-task setting on, also the length check and Claude Sonnet |
| `GATE_MODEL` | `typesafe/jev-1.14` | decision model; a Bedrock id such as `eu.amazon.nova-micro-v1:0` uses a prompted Bedrock model instead |
| `TUTOR_MODEL` | `eu.anthropic.claude-haiku-5-5` | vision tutor (Bedrock `eu.*` profile or in-region model) |
| `TUTOR_EFFORT` | `low` | Claude reasoning effort: `low`, `medium`, `high` |
| `POINTER_MODEL` | `eu.anthropic.claude-haiku-5-5` | picks the lines to circle |
| `CACHE_PROMPT` | on | `0` turns off prompt caching of the tutor instructions |
| `ACK` | on | `0`: no spoken acknowledgement while the tutor works |
| `SPECULATE` | on | `0`: don't start the tutor before the decision is in |
| `FEEDBACK` | on outside production | `1` / `0`: the feedback button |
| `APP_PASSWORD` | none (no login) | shared password for the whole site |
| `PORT` | `8787` | API port |
| `RAG_BUCKET` | | S3 bucket and S3 Vectors bucket (same name) for lecture material; needed for uploads and search |
| `RAG_DATA_DIR` | `data` | where the lecture library's database (`library.db`) is stored |
| `RAG_SUMMARY_DELAY_MS` | `3000` | how long a folder must be quiet before its AI subtitle is refreshed |
| `READ_MODEL` | `eu.amazon.nova-pro-v1:0` | vision model that reads scanned / handwritten pages and figure slides at upload |
| `RAG_CONTEXT` | on | `0`: no AI description per slide at upload (faster uploads, the right slide lands first less often) |
| `RAG_MIN_SCORE` | `0.15` | rerank score a passage needs to reach the tutor's prompt |
| `RAG_BUDGET_MS` | `2500` | longest a turn waits for lecture material before the tutor answers without it |
| `RAG_SHOW_SCORE` | `0.5` | rerank score the best passage needs to be shown to the student as a source card |
| `SMOKE_URL`, `SMOKE_VOICE`, `JUDGE_MODEL` | | for `npm run smoke` and `scripts/eval-tutor.ts` |

URL knobs on the iPad: `?vad=900` (end-of-speech silence, ms), `?bargein=0` (mic deaf while the tutor talks), `?ui=rail`.

### Design
The Liquid Glass **floating capsule** is the design: one toolbar capsule over the sheet and the mic in its own glass bubble. A **glass rail** along the left edge is available under Settings (the gear) → Layout, or with `?ui=rail`. The choice is remembered per device. Behind the glass is a single blue diagonal gradient, the product icon sits at the top left of the capsule layout, and bubbles, menus and the lecture viewer spring in (nothing moves with Reduce Motion).

The app follows your system appearance, including live changes. Use **Dark mode** in Settings (the gear) to switch between dark and light for the current page. Opening or reloading the page restores the system setting. The worksheet stays white in either mode.

On iPad, tap any pen color or the eraser with Apple Pencil in either layout. The tool buttons handle Pencil taps directly so that switching tools works even when Safari skips the click. Erasing starts when the Pencil touches the worksheet.

### Models
AWS eu-central-1, plus one OpenRouter call for the decision; the [long-task setting](#long-tasks-stronger-tutor-setting) adds more (see [docs/benchmark.md](docs/benchmark.md)):

| Role | Model |
|---|---|
| speech-to-text | **Amazon Transcribe** streaming (en-US / de-DE / fr-FR), fed while the student talks |
| **decision model**: "is there something new for the tutor?" YES / NO / **STOP** (the student says "stop", "never mind": the tutor drops what it was saying or about to say), sees the conversation | **TypeSafe Jev 1.14**, a dedicated decision model on OpenRouter's Decisions API. ~200 ms, 66/66 in the benchmark (Nova Micro: 334 ms, 63/66) |
| **tutor**: one vision call on the page, plain spoken text, streamed | Claude **Haiku 5.5** (Bedrock `eu.anthropic.claude-haiku-5-5`), effort low |
| **length check**, only with the setting on: "is the task the student asks about very long, with a lot of handwriting?" | **Jev 1.14** with the page image, a separate request next to the decision |
| **long-task tutor**, only for those tasks | Claude **Sonnet 5.5**, effort medium, through OpenRouter with Amazon Bedrock as the provider |
| **pointer**: which lines did the reply mention? | Claude **Haiku 5.5**, thinking disabled, about 1 s |
| lecture material: embeddings (text, and slide images for figures) | **Cohere Embed v4** (`eu.cohere.embed-v4:0`) |
| lecture material: ranking the 20 nearest chunks | **Cohere Rerank 3.5** (`cohere.rerank-v3-5:0`) |
| lecture material, once per upload: reading scanned / handwritten pages and figures, a plain-language description + likely student questions per slide, folder subtitles | **Amazon Nova Pro** (`eu.amazon.nova-pro-v1:0`) |
| tutor's voice | **Amazon Polly**, generative ("natural") or neural ("fast") voices, picked in Settings. In English, Polly would read `5y` as "5 years" and `4h` as "4 hours", so those letters are spelled out when they touch a number |

**Credentials and data flow.** The server supplies AWS credentials to the AWS SDK and keeps the OpenRouter key server-side. Audio goes through the app server to Amazon Transcribe. The default decision call sends conversation text to OpenRouter and sets `data_collection: "deny"`. The tutor sends a worksheet snapshot to Bedrock. The optional long-task setting sends a copy of the worksheet and conversation through OpenRouter as described below.

### Long tasks (stronger tutor setting)

Settings (gear) → **Long tasks → Stronger tutor**. Off by default, remembered per device. It is about the amount of writing, not difficulty: a short hard proof, a page of several short exercises, or a long printed text with little handwriting stay on Haiku.

- **Off:** the turn is the same as without the feature: no extra request, and no image leaves AWS.
- **On:** the iPad sends `long_task_tutor: true` and a second copy of the page (`long_task_image`). The newest eligible mark since the previous accepted turn's page capture sets the focus, including marks drawn while the reply plays. A follow-up can reuse that focus on the same page. When Jev identifies an exercise explicitly named by the student, its verdict supersedes the saved mark. The Jev copy shows the focus and the turn includes its position. The copy is scaled down only as far as Jev requires. If the resulting image is smaller than 256 px on either side or 78,400 pixels in total, the app skips the length check. The tutor's page and focus crop keep their existing resolution limits. The server validates the setting, image field type and optional focus position. [OpenRouter's image limits](https://openrouter.ai/docs/guides/community/multimodal-decisions#limits)
- Eligible typed questions and spoken turns start the length check alongside the decision model and the speculative Haiku call. A check may run while the student is thinking aloud. The action decision stays text only. Filler and "stop" sentences that the app recognises itself start no check.
- Jev must identify one exercise with a score of at least 60% and give that exercise at least 80% for very long handwritten work before Sonnet replaces Haiku. A saved mark can only be used for a request about that same exercise. An explicit name, description or location takes precedence. If the check fails, takes more than 1.5 s, or is still pending when Haiku's first sentence is ready, Haiku answers.
- Requests covering the page, several exercises, or a different exercise the student has yet to identify use Haiku. These requests clear the saved focus when the tutor accepts the turn. Clear wording can skip the image check entirely.
- Only the student's pen or pointer can set the captured focus. Green steps written by the tutor remain visible on the page.
- Sonnet has 15 s to select an app-written hint, clarification or confirmation. It can choose a question about a particular handwritten line. The server renders the selection in the session language and passes that text to speech. A failed request, unsupported selection or request for a different reply falls back to Haiku.
- When Jev chooses the exercise described in words, Sonnet and the annotation picker use the full page and the student's request. For a marked exercise, Sonnet uses the captured focus. The annotation picker uses that focus and the lines inside Jev's estimated exercise box. If the box is missing or too uncertain, the reply still plays.
- Haiku always uses its standard page, crop and annotation scope, including when Sonnet falls back. If the focus for a marked Sonnet turn differs from Haiku's, the app sends a separate crop for Sonnet.

**What leaves AWS with the setting on.** For turns that start a length check, the page copy and conversation go to Jev through OpenRouter, including when the action decision later says "no". For turns routed to Sonnet, the page image and conversation go to Sonnet through OpenRouter on Amazon Bedrock. Sonnet also receives the focus crop when Jev selects the marked exercise. Both requests set `data_collection: "deny"`.

**Prompt caching:** the fixed tutor instructions end with a Bedrock cache point; repeated turns read ~1300 tokens from the cache (a tenth of the price).

**Access:** with `APP_PASSWORD` set, the app, its files and `/api` need a login first (`/login`, a 30-day cookie); `/api/health`, the icons and the manifest stay open. Without it (local default) there is no login. `/api/listen` in production also refuses browser requests from another origin and caps a recording at 30 s. Transcribe starts as soon as a recording starts; the page snapshot and history are checked before the decision and tutor calls.

**Feedback button (testing).** With `FEEDBACK=1` (or a non-production start without `FEEDBACK=0`), a small icon sits under the reply bubble. Submitting a note saves the conversation, the last 300 turn events (without audio), and a fresh screenshot of the current page. The report also includes the exact full-page JPEG and standard focus crop sent with recent voice and typed turns, including turns the tutor decided to skip. Each `turn_snapshots` entry uses the same turn ID as the events and records the capture time, page number, and focus kind. The top-level `page_image` still identifies the screenshot taken at submission.

The browser keeps a rolling window of up to 12 turns and 6 MiB of distinct turn JPEGs in the current tab. Opening another PDF or closing the tab clears it. A feedback submission favors newer turns that fit the 8 MiB request limit. The server stores the report under `feedback/` alongside its JPEG files, with filenames in the JSON and one file per distinct image. The directory is git-ignored. Use `FEEDBACK=1 npm start` for the tailnet test build.

Tests are not run all the time, only when a developer asks for them (this applies to coding agents too, see [AGENTS.md](AGENTS.md)). `npm test` uses fake models and costs nothing; `npm run smoke`, the benchmarks and the evals spend credits.

| Script | What |
|---|---|
| `npm run dev` | Vite + API server with reload |
| `npm run build && npm start` | production build served by the API server on :8787 |
| `npm run typecheck` | TypeScript check |
| `npm test` | pipeline and long-task routing with fake models and voice, sentence splitting, history and interruptions, annotation tools and placement, speech conversion, tutor controls, voice-activity detection, Pencil touch guard and password gate |
| `npm run smoke [-- 3]` | live end-to-end run against a **running** server over the real WebSocket: Polly-made speech streamed in real time → Transcribe → decision → tutor → Polly. `SMOKE_URL=https://…:8445` for the tailnet |
| `npx tsx scripts/bench.ts [gate\|tutor]` | model benchmark |
| `npx tsx scripts/bench-decision.ts` | decision model benchmark (YES / NO / STOP): Jev vs Nova Micro |
| `npx tsx scripts/eval-tutor.ts [--runs 3]` | tutor prompt eval on the synthetic Socratic cases (`tests/fixtures/socratic`), graded by Claude Sonnet 5.5 |
| `npx tsx scripts/eval-long.ts [--tutor]` | length check on the synthetic pages in `tests/fixtures/long`. With `--tutor`, also reports Sonnet's reply selections on the long cases (spends OpenRouter credits). |
| `npm run sample` | regenerate `public/sample-worksheet.pdf` |
| `npm run fixture` | regenerate the handwritten test page in `tests/fixtures/` (needs Poppler's `pdftoppm`; PDF copy in `tmp/`) |
| `npm run test:export` | PDF export round-trip into `tmp/` |

### Install it as an app (PWA)

The production build is a Progressive Web App: a manifest, home-screen icons and a service worker (`public/sw.js`). It opens full screen without browser bars, starts instantly from the cache, and still opens when offline or when the server is down. You can keep writing on the sheet; the tutor itself needs the network, and `/api` is never cached. The service worker only runs in the production build, so `npm run dev` always reloads fresh code.

iOS needs HTTPS with a real certificate before it will install the app or allow the mic. On a tailnet: `npm run build && npm start`, then `tailscale serve --bg --https=8445 http://127.0.0.1:8787`, open `https://<machine>.<tailnet>.ts.net:8445` in Safari → Share → **Add to Home Screen**. Stop it with `tailscale serve --https=8445 off`. On Android/Chrome/desktop: the install icon in the address bar. Icons come from `python3 scripts/make-icons.py` (needs Pillow). After changing `public/sw.js`, bump `VERSION` in it so old caches are dropped.

## Self-host

Set a strong, unique `APP_PASSWORD` in `.env` before exposing the server to anyone else. The password grants access to the entire lecture library, including editing and deletion. Share it only with trusted participants and serve the app over HTTPS. This version is suitable for a private demo or a single trusted group.

Run the production build directly:

```bash
npm run build
npm start
```

Or build and run the supplied container. Set the optional app-specific AWS credentials in the env file for local Docker, or give the container a workload role on your host. Keep credentials in the runtime environment or your host's secret manager.

```bash
docker build -t learnassist .
docker run --rm -p 127.0.0.1:8787:8787 --env-file .env -v learnassist-data:/app/data learnassist
```

Keep the API behind a TLS reverse proxy that forwards WebSocket upgrades and streams API responses without buffering. Back up the persistent data directory if you use lecture uploads. It contains the library database that links uploaded files and vectors to their folders. See [lecture storage and permissions](docs/rag.md#storage).

## Demo script
Problem 1 on the sample sheet: `-3x + 7 > 19`. Write `-3x > 12` → `x > -4` (the classic forgotten sign flip).
- Ask *"why is this wrong?"* → a short filler at once ("Let me take a look."), then a spoken question about your steps.
- Keep asking *"I still don't get it"* → the questions get more specific, never the answer.
- Fix it and ask *"is this right?"* → a short confirmation, no follow-up question.
- Say *"stop"* or *"never mind, I got it"* → it goes quiet.
- Say something that isn't for the tutor ("ok let me read this…") → it stays quiet (it is still in the history, marked as not addressed).
- Talk over the tutor → it stops; the history keeps what you heard, marked as interrupted.
- Settings (gear) → **Tutor voice**: natural (generative) or fast (neural) Polly voices.
- Say *"I don't get it"* a fourth time → the tutor writes the next step in green; ask about it and it gets circled.
- **Undo / redo**: toolbar icons, Ctrl+Z / Ctrl+Shift+Z, or on iPad a **two-finger tap** (undo) / **three-finger tap** (redo). **Export** → your handwriting as vector ink on the original sheet.
- Console helpers: `learnassist.ask("why is this wrong?")` (typed question), `learnassist.history()`, `learnassist.interrupt()` (same as talking over the tutor).

## How it works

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

### Drawing on the page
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

### Latency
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
No code comments (see [AGENTS.md](AGENTS.md)): they go stale too fast. Explanations belong in this README or `docs/`.

> ⚠️ Never commit API keys or AWS credentials. Use `.env` (git-ignored).

## License
This repository is the state of LearnAssist at the end of HackaTUM 2026. It is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): you may read, run, change and share it for any noncommercial purpose, such as learning, research, teaching or personal use. Commercial use needs written permission from Emanuel Medina ([emanuel.medina@tum.de](mailto:emanuel.medina@tum.de)) and Tobias Eppacher ([tobias.eppacher@tum.de](mailto:tobias.eppacher@tum.de)).

The handwriting font `bench/corpus/fonts/Caveat.ttf` is not covered by that license; it stays under the SIL Open Font License ([bench/corpus/fonts/OFL.txt](bench/corpus/fonts/OFL.txt)).
