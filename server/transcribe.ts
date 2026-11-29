import { StartStreamTranscriptionCommand, type AudioStream, type LanguageCode } from "@aws-sdk/client-transcribe-streaming";
import type { Lang } from "../shared/schema.ts";
import { transcribeClient } from "./aws.ts";

const LANGUAGE: Record<Lang, LanguageCode> = { en: "en-US", de: "de-DE", fr: "fr-FR" };
export const SAMPLE_RATE = 16_000;
export const STT_MODEL = "amazon transcribe (streaming)";

export class Transcription {
  private queue: Uint8Array[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  private readonly abort = new AbortController();
  private finals: string[] = [];
  private partial = "";
  private readonly done: Promise<void>;

  constructor(lang: Lang, private onPartial?: (text: string) => void) {
    this.done = this.run(lang);
    this.done.catch(() => {});
  }

  push(pcm: Uint8Array) {
    if (this.ended) return;
    this.queue.push(pcm);
    this.wake?.();
  }

  get text(): string {
    return [...this.finals, this.partial].join(" ").replace(/\s+/g, " ").trim();
  }

  async finish(maxWaitMs = 1500): Promise<string> {
    this.close();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([this.done, new Promise<void>((r) => (timer = setTimeout(r, maxWaitMs)))]);
    } finally {
      clearTimeout(timer);
      this.abort.abort();
    }
    return this.text;
  }

  cancel() {
    this.close();
    this.abort.abort();
  }

  private close() {
    this.ended = true;
    this.wake?.();
  }

  private async *audio(): AsyncIterable<AudioStream> {
    for (;;) {
      if (this.queue.length) {
        const chunk = Buffer.concat(this.queue.splice(0, 4));
        yield { AudioEvent: { AudioChunk: chunk } };
      } else if (this.ended) return;
      else await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }

  private async run(lang: Lang) {
    const res = await transcribeClient().send(
      new StartStreamTranscriptionCommand({
        LanguageCode: LANGUAGE[lang],
        MediaEncoding: "pcm",
        MediaSampleRateHertz: SAMPLE_RATE,
        AudioStream: this.audio(),
        EnablePartialResultsStabilization: true,
        PartialResultsStability: "high",
      }),
      { abortSignal: this.abort.signal },
    );
    for await (const ev of res.TranscriptResultStream ?? []) {
      const results = ev.TranscriptEvent?.Transcript?.Results ?? [];
      for (const r of results) {
        const text = r.Alternatives?.[0]?.Transcript?.trim() ?? "";
        if (r.IsPartial) this.partial = text;
        else {
          if (text) this.finals.push(text);
          this.partial = "";
        }
      }
      if (results.length) this.onPartial?.(this.text);
    }
  }
}
