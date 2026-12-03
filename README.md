# LearnAssist

**An always-on AI tutor that sees what you're pointing at and helps you think, without giving away the answer.**

Built at **HackaTUM 2026** for the Reply AI on Campus and IMC Tech for Good tracks. [Devpost](https://devpost.com/software/learassist)

> **This is a snapshot from the end of HackaTUM 2026.** LearnAssist is still being developed in a private repository. This snapshot does not get the newer features and fixes.

## Demo video

[![LearnAssist demo video](https://img.youtube.com/vi/TepO4bxjA_Y/maxresdefault.jpg)](https://www.youtube.com/watch?v=TepO4bxjA_Y)

## Idea
Asking an AI for homework help today means stopping, writing a prompt, pasting it into a chatbot, and getting the full solution back. LearnAssist removes the prompt and the spoiler:

- 📄 **Write on your worksheet PDF** with Apple Pencil, add blank pages for scratch work, and export it again with your ink.
- 🎙️ **Always listening.** Just ask out loud. A decision model works out whether you are talking to the tutor, and the tutor answers by voice.
- 🧭 **Socratic, never the answer:** short guiding questions that get more specific each time you're stuck. Correct work is just confirmed.
- 🖍️ **Points at your work:** a red laser pointer circles the line or term the tutor is talking about.
- ✍️ **Unstuck after three tries:** the tutor writes the next step in green under your work and leaves the calculation to you.
- 🗣️ **Talk over it, or say "stop":** the tutor goes quiet and remembers only what you actually heard.
- 📚 **Your lecture, not the internet:** upload slides, scripts and handwritten notes. The tutor uses them, and a card opens the exact page. Details: [docs/rag.md](docs/rag.md).

## Run locally

You need an up-to-date Node.js 22 release, npm, an AWS account with access to the services listed under [Models](docs/setup.md#models), and an OpenRouter API key for the default decision model. The app uses the AWS credential provider chain by default. If you use the app-specific AWS variables instead, put your own credentials in `.env`. Keep this file local.

```bash
npm ci
cp .env.example .env
```

Set `OPENROUTER_API_KEY` in `.env`. Set `AWS_REGION` to the region where your AWS services are configured. The default tutor uses an EU Bedrock inference profile (see [Models](docs/setup.md#models)). The AWS identity running the server needs permission to invoke the configured Bedrock models, stream Amazon Transcribe, and list and synthesize Amazon Polly voices. Set `RAG_BUCKET` only if you want lecture uploads and search. See [lecture storage setup](docs/rag.md#storage).

```bash
HTTPS=1 npm run dev
```

Open `https://localhost:5173`, or open `https://<laptop-ip>:5173` on an iPad on the same network. Accept the local development certificate, tap **Sample**, and enable the mic.

All environment variables, models, scripts, PWA install and self-hosting: [docs/setup.md](docs/setup.md). How a turn flows through the system, drawing on the page and latency: [docs/architecture.md](docs/architecture.md). Model choice: [docs/benchmark.md](docs/benchmark.md).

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

## License
This repository is the state of LearnAssist at the end of HackaTUM 2026. It is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): you may read, run, change and share it for any noncommercial purpose, such as learning, research, teaching or personal use. Commercial use needs written permission from Emanuel Medina ([emanuel.medina@tum.de](mailto:emanuel.medina@tum.de)) and Tobias Eppacher ([tobias.eppacher@tum.de](mailto:tobias.eppacher@tum.de)).

The handwriting font `bench/corpus/fonts/Caveat.ttf` is not covered by that license; it stays under the SIL Open Font License ([bench/corpus/fonts/OFL.txt](bench/corpus/fonts/OFL.txt)).
