# Setup and configuration

Back to the [README](../README.md).

## Environment variables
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

## Design
The Liquid Glass **floating capsule** is the design: one toolbar capsule over the sheet and the mic in its own glass bubble. A **glass rail** along the left edge is available under Settings (the gear) → Layout, or with `?ui=rail`. The choice is remembered per device. Behind the glass is a single blue diagonal gradient, the product icon sits at the top left of the capsule layout, and bubbles, menus and the lecture viewer spring in (nothing moves with Reduce Motion).

The app follows your system appearance, including live changes. Use **Dark mode** in Settings (the gear) to switch between dark and light for the current page. Opening or reloading the page restores the system setting. The worksheet stays white in either mode.

On iPad, tap any pen color or the eraser with Apple Pencil in either layout. The tool buttons handle Pencil taps directly so that switching tools works even when Safari skips the click. Erasing starts when the Pencil touches the worksheet.

## Models
AWS eu-central-1, plus one OpenRouter call for the decision; the [long-task setting](#long-tasks-stronger-tutor-setting) adds more (see [benchmark.md](benchmark.md)):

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

## Long tasks (stronger tutor setting)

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

## Prompt caching, access and feedback

**Prompt caching:** the fixed tutor instructions end with a Bedrock cache point; repeated turns read ~1300 tokens from the cache (a tenth of the price).

**Access:** with `APP_PASSWORD` set, the app, its files and `/api` need a login first (`/login`, a 30-day cookie); `/api/health`, the icons and the manifest stay open. Without it (local default) there is no login. `/api/listen` in production also refuses browser requests from another origin and caps a recording at 30 s. Transcribe starts as soon as a recording starts; the page snapshot and history are checked before the decision and tutor calls.

**Feedback button (testing).** With `FEEDBACK=1` (or a non-production start without `FEEDBACK=0`), a small icon sits under the reply bubble. Submitting a note saves the conversation, the last 300 turn events (without audio), and a fresh screenshot of the current page. The report also includes the exact full-page JPEG and standard focus crop sent with recent voice and typed turns, including turns the tutor decided to skip. Each `turn_snapshots` entry uses the same turn ID as the events and records the capture time, page number, and focus kind. The top-level `page_image` still identifies the screenshot taken at submission.

The browser keeps a rolling window of up to 12 turns and 6 MiB of distinct turn JPEGs in the current tab. Opening another PDF or closing the tab clears it. A feedback submission favors newer turns that fit the 8 MiB request limit. The server stores the report under `feedback/` alongside its JPEG files, with filenames in the JSON and one file per distinct image. The directory is git-ignored. Use `FEEDBACK=1 npm start` for the tailnet test build.

## Scripts

Tests are not run all the time, only when a developer asks for them (this applies to coding agents too, see [AGENTS.md](../AGENTS.md)). `npm test` uses fake models and costs nothing; `npm run smoke`, the benchmarks and the evals spend credits.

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

## Install it as an app (PWA)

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

Keep the API behind a TLS reverse proxy that forwards WebSocket upgrades and streams API responses without buffering. Back up the persistent data directory if you use lecture uploads. It contains the library database that links uploaded files and vectors to their folders. See [lecture storage and permissions](rag.md#storage).
