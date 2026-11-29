export type MicState = "off" | "listening" | "speech" | "paused";

export interface MicOptions {
  onSpeechStart?: (pcm: Int16Array) => void;
  onSpeechAudio?: (pcm: Int16Array) => void;
  onSpeechEnd?: (ok: boolean, durationMs: number) => void;
  onState?: (s: MicState) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
  onBargeIn?: () => void;
  endSilenceMs?: number;
  bargeIn?: boolean;
}

const TARGET_RATE = 16_000;
const FRAME_MS = 32;
const PRE_ROLL_MS = 400;
export const END_SILENCE_MS = 650;
const MIN_SPEECH_MS = 350;
const MAX_UTTERANCE_MS = 20_000;
const BARGE_MIN_RMS = 0.03;
const BARGE_FLOOR_RATIO = 8;
const BARGE_MS = 250;

export class MicListener {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private paused = false;
  private tutorSpeaking = false;
  private state: MicState = "off";

  private noiseFloor = 0.004;
  private inSpeech = false;
  private speechMs = 0;
  private silenceMs = 0;
  private preRoll: Float32Array[] = [];
  private utterance: Float32Array[] = [];
  private utteranceMs = 0;
  private srcRate = 48_000;
  private down = new Downsampler(48_000);

  constructor(private opts: MicOptions) {}

  static supported(): boolean {
    return !!(typeof navigator.mediaDevices?.getUserMedia === "function" && (window.AudioContext || (window as any).webkitAudioContext));
  }

  async start(): Promise<void> {
    if (this.ctx) return;
    const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    void ctx.resume();
    this.ctx = ctx;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      this.ctx = null;
      void ctx.close();
      const name = (e as DOMException).name;
      this.opts.onError?.(
        name === "NotAllowedError"
          ? "Microphone blocked. On iPad: Settings → Safari → Microphone → Allow (or the aA menu → Website Settings), then tap the mic again."
          : name === "NotFoundError"
            ? "No microphone found."
            : `Microphone error: ${(e as Error).message}`,
      );
      throw e;
    }
    try {
      this.srcRate = ctx.sampleRate;
      this.source = ctx.createMediaStreamSource(this.stream);
      const frame = 2 ** Math.round(Math.log2((ctx.sampleRate * FRAME_MS) / 1000));
      this.node = ctx.createScriptProcessor(frame, 1, 1);
      this.node.onaudioprocess = (ev) => this.process(ev.inputBuffer.getChannelData(0));
      this.source.connect(this.node);
      this.node.connect(ctx.destination);
    } catch (e) {
      this.stop();
      this.opts.onError?.(`Microphone error: ${(e as Error).message}`);
      throw e;
    }
    this.setState("listening");
  }

  stop() {
    this.node?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.node = null;
    this.source = null;
    this.stream = null;
    this.reset();
    this.setState("off");
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) this.reset();
    if (this.ctx) this.setState(p ? "paused" : "listening");
  }

  setTutorSpeaking(on: boolean) {
    if (on === this.tutorSpeaking) return;
    this.tutorSpeaking = on;
    if (on && !this.inSpeech) this.reset();
    if (this.ctx && !this.paused) this.setState(on && this.opts.bargeIn === false ? "paused" : "listening");
  }

  get running() {
    return !!this.ctx;
  }

  private reset() {
    if (this.inSpeech) this.opts.onSpeechEnd?.(false, this.utteranceMs);
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.utterance = [];
    this.utteranceMs = 0;
    this.preRoll = [];
  }

  private setState(s: MicState) {
    if (s !== this.state) {
      this.state = s;
      this.opts.onState?.(s);
    }
  }

  private process(input: Float32Array) {
    const chunk = new Float32Array(input);
    const ms = (chunk.length / this.srcRate) * 1000;
    let sum = 0;
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
    const rms = Math.sqrt(sum / chunk.length);
    this.opts.onLevel?.(Math.min(1, rms / 0.08));
    if (this.paused) return;
    const guarded = this.tutorSpeaking;
    if (guarded && this.opts.bargeIn === false) return;

    const loud = guarded ? rms > Math.max(BARGE_MIN_RMS, this.noiseFloor * BARGE_FLOOR_RATIO) : rms > Math.max(0.012, this.noiseFloor * 3.2);
    if (!this.inSpeech) {
      if (!guarded) this.noiseFloor = this.noiseFloor * 0.97 + Math.min(rms, 0.05) * 0.03;
      this.preRoll.push(chunk);
      while (this.preRoll.length * ms > PRE_ROLL_MS) this.preRoll.shift();
      if (loud) {
        this.speechMs += ms;
        if (this.speechMs >= (guarded ? BARGE_MS : 96)) {
          if (guarded) {
            this.tutorSpeaking = false;
            this.opts.onBargeIn?.();
          }
          this.inSpeech = true;
          this.silenceMs = 0;
          this.utterance = [...this.preRoll];
          this.utteranceMs = this.preRoll.length * ms;
          this.down = new Downsampler(this.srcRate);
          this.opts.onSpeechStart?.(this.down.push(this.preRoll));
          this.preRoll = [];
          this.setState("speech");
        }
      } else this.speechMs = Math.max(0, this.speechMs - ms);
      return;
    }

    this.utterance.push(chunk);
    this.utteranceMs += ms;
    this.opts.onSpeechAudio?.(this.down.push([chunk]));
    if (loud) {
      this.silenceMs = 0;
      this.speechMs += ms;
    } else this.silenceMs += ms;

    if (this.silenceMs >= (this.opts.endSilenceMs ?? END_SILENCE_MS) || this.utteranceMs >= MAX_UTTERANCE_MS) {
      const voiced = this.speechMs;
      const dur = this.utteranceMs;
      this.inSpeech = false;
      this.reset();
      this.setState("listening");
      this.opts.onSpeechEnd?.(voiced >= MIN_SPEECH_MS, dur);
    }
  }
}

export class Downsampler {
  private rest = new Float32Array(0);
  private restStart = 0;
  private next = 0;
  private readonly ratio: number;
  constructor(srcRate: number) {
    this.ratio = srcRate / TARGET_RATE;
  }

  push(chunks: Float32Array[]): Int16Array {
    const total = this.rest.length + chunks.reduce((n, c) => n + c.length, 0);
    const src = new Float32Array(total);
    src.set(this.rest, 0);
    let off = this.rest.length;
    for (const c of chunks) {
      src.set(c, off);
      off += c.length;
    }
    const end = this.restStart + total;
    const out: number[] = [];
    while (this.next + this.ratio <= end) {
      const a = Math.floor(this.next) - this.restStart, b = Math.floor(this.next + this.ratio) - this.restStart;
      let s = 0;
      for (let j = a; j < b; j++) s += src[j];
      const v = Math.max(-1, Math.min(1, s / Math.max(1, b - a)));
      out.push(v < 0 ? v * 0x8000 : v * 0x7fff);
      this.next += this.ratio;
    }
    const keep = Math.floor(this.next) - this.restStart;
    this.rest = src.slice(keep);
    this.restStart += keep;
    return Int16Array.from(out);
  }
}
