const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

export interface ClipTag {
  turn: number | string;
  seq: number | null;
}

interface Clip {
  data: string;
  tag: ClipTag;
}

export class TutorVoice {
  private el: HTMLAudioElement | null = null;
  private queue: Clip[] = [];
  private current: Clip | null = null;
  private playing = false;
  private waiters: (() => void)[] = [];
  private clipId = 0;
  private held = false;

  onPlayingChange?: (playing: boolean) => void;
  onClipStarted?: (tag: ClipTag) => void;
  onClipEnded?: (tag: ClipTag) => void;

  unlock() {
    if (!this.el) this.el = new Audio();
    if (this.playing) return;
    this.el.onended = this.el.onerror = null;
    this.el.src = SILENCE;
    void this.el.play().catch(() => {});
  }

  enqueue(mp3Base64: string, tag: ClipTag) {
    if (!this.el) this.unlock();
    this.queue.push({ data: mp3Base64, tag });
    this.kick();
  }

  hold(on: boolean) {
    this.held = on;
    if (!on) this.kick();
  }

  private kick() {
    if (this.playing || this.held || !this.queue.length) return;
    this.playing = true;
    this.onPlayingChange?.(true);
    this.next();
  }

  idle(): Promise<void> {
    return this.playing || this.queue.length ? new Promise((r) => this.waiters.push(r)) : Promise.resolve();
  }

  get speaking() {
    return this.playing;
  }

  cancel(which: (tag: ClipTag) => boolean): { tag: ClipTag; played: number } | null {
    this.queue = this.queue.filter((c) => !which(c.tag));
    if (!this.current || !which(this.current.tag)) {
      if (!this.playing && !this.queue.length) this.finish();
      return null;
    }
    const cut = { tag: this.current.tag, played: this.el && this.el.duration > 0 ? Math.min(1, this.el.currentTime / this.el.duration) : 0 };
    this.clipId++;
    this.el?.pause();
    this.next();
    return cut;
  }

  stop(): { tag: ClipTag; played: number } | null {
    const cut = this.current && this.el ? { tag: this.current.tag, played: this.el.duration > 0 ? Math.min(1, this.el.currentTime / this.el.duration) : 0 } : null;
    this.queue = [];
    this.current = null;
    this.clipId++;
    this.el?.pause();
    this.finish();
    return cut;
  }

  private next() {
    const clip = this.held ? undefined : this.queue.shift();
    if (!clip && this.queue.length) {
      this.current = null;
      this.playing = false;
      this.onPlayingChange?.(false);
      return;
    }
    this.current = clip ?? null;
    if (!clip) return this.finish();
    const el = this.el!;
    const id = ++this.clipId;
    const done = (heard: boolean) => {
      if (!this.playing || id !== this.clipId) return;
      this.clipId++;
      if (heard) this.onClipEnded?.(clip.tag);
      this.next();
    };
    el.onended = () => done(true);
    el.onerror = () => done(false);
    el.src = `data:audio/mpeg;base64,${clip.data}`;
    el.play().then(
      () => id === this.clipId && this.onClipStarted?.(clip.tag),
      () => done(false),
    );
  }

  private finish() {
    const was = this.playing;
    this.playing = false;
    this.current = null;
    if (was) this.onPlayingChange?.(false);
    const w = this.waiters;
    this.waiters = [];
    w.forEach((r) => r());
  }
}
