import { test } from "node:test";
import assert from "node:assert/strict";
import { Downsampler, MicListener, type MicOptions } from "../src/voice/mic.ts";

const RATE = 48_000;
const FRAME = 2048;
function feed(m: MicListener, seconds: number, amp: number) {
  const n = Math.round((seconds * RATE) / FRAME);
  for (let f = 0; f < n; f++) {
    const buf = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i++) buf[i] = amp * Math.sin((2 * Math.PI * 220 * (f * FRAME + i)) / RATE) + (Math.random() - 0.5) * 0.002;
    (m as any).process(buf);
  }
}

function recorder() {
  const done: { samples: number; ms: number }[] = [];
  const dropped: number[] = [];
  let cur: number | null = null;
  const opts: MicOptions = {
    onSpeechStart: (pcm) => (cur = pcm.length),
    onSpeechAudio: (pcm) => {
      assert.notEqual(cur, null, "audio only between start and end");
      cur! += pcm.length;
    },
    onSpeechEnd: (ok, ms) => {
      if (ok) done.push({ samples: cur!, ms });
      else dropped.push(ms);
      cur = null;
    },
  };
  return { opts, done, dropped };
}

test("one streamed utterance per spoken phrase, with pre-roll; noise and clicks ignored", () => {
  const r = recorder();
  const m = new MicListener(r.opts);
  (m as any).srcRate = RATE;
  feed(m, 1.5, 0);
  feed(m, 0.05, 0.2);
  feed(m, 1.0, 0);
  assert.equal(r.done.length, 0, "click ignored");
  feed(m, 1.2, 0.1);
  feed(m, 1.2, 0);
  assert.equal(r.done.length, 1);
  assert.ok(r.done[0].ms > 1500 && r.done[0].ms < 3000, `duration ${r.done[0].ms}`);
  assert.ok(Math.abs(r.done[0].samples / 16_000 - r.done[0].ms / 1000) < 0.1, "16 kHz samples sent match the duration (pre-roll included)");
  feed(m, 0.8, 0.1);
  feed(m, 1.2, 0);
  assert.equal(r.done.length, 2, "second phrase");
});

test("Downsampler: 48 kHz → 16 kHz without losing samples between chunks", () => {
  const d = new Downsampler(48_000);
  let n = 0;
  for (let i = 0; i < 10; i++) n += d.push([new Float32Array(1000).fill(0.5)]).length;
  assert.ok(Math.abs(n - 10_000 / 3) <= 1, `${n} samples`);
  const d2 = new Downsampler(44_100);
  let n2 = 0;
  for (let i = 0; i < 44; i++) n2 += d2.push([new Float32Array(1002)]).length;
  assert.ok(Math.abs(n2 - (44 * 1002 * 16_000) / 44_100) <= 1, `${n2} samples at 44.1 kHz`);
});

test("paused (tutor speaking) → nothing is recorded", () => {
  const r = recorder();
  const out = r.done;
  const m = new MicListener(r.opts);
  (m as any).srcRate = RATE;
  m.setPaused(true);
  feed(m, 1.0, 0.1);
  feed(m, 1.2, 0);
  assert.equal(out.length, 0);
  m.setPaused(false);
  feed(m, 1.0, 0.1);
  feed(m, 1.2, 0);
  assert.equal(out.length, 1);
});

test("end of speech after ~650 ms; a short pause mid-sentence does not cut the utterance", () => {
  const r = recorder();
  const out = r.done;
  const m = new MicListener(r.opts);
  (m as any).srcRate = RATE;
  feed(m, 1.0, 0);
  feed(m, 0.8, 0.1);
  feed(m, 0.45, 0);
  feed(m, 0.6, 0.1);
  feed(m, 0.5, 0);
  assert.equal(out.length, 0, "not cut during a 450 ms pause, not ended after 500 ms");
  feed(m, 0.25, 0);
  assert.equal(out.length, 1, "ended after ~650 ms of silence");
  assert.ok(out[0].ms > 2000, `one utterance with both halves (${out[0].ms} ms)`);
});

test("barge-in: the tutor's echo is ignored, the student talking over it is caught and recorded", () => {
  const r = recorder();
  const out = r.done;
  let barged = 0;
  const m = new MicListener({ ...r.opts, onBargeIn: () => barged++ });
  (m as any).srcRate = RATE;
  feed(m, 1.0, 0);
  m.setTutorSpeaking(true);
  feed(m, 2.0, 0.02);
  feed(m, 0.15, 0.1);
  feed(m, 0.5, 0);
  assert.equal(barged, 0, "echo and a cough are not a barge-in");
  assert.equal(out.length, 0);
  feed(m, 1.0, 0.1);
  assert.equal(barged, 1);
  feed(m, 1.0, 0);
  assert.equal(out.length, 1, "what they said is recorded");
});

test("bargeIn: false → the mic is deaf while the tutor speaks (old behaviour)", () => {
  const r = recorder();
  const out = r.done;
  let barged = 0;
  const m = new MicListener({ ...r.opts, onBargeIn: () => barged++, bargeIn: false });
  (m as any).srcRate = RATE;
  m.setTutorSpeaking(true);
  feed(m, 1.0, 0.1);
  feed(m, 1.0, 0);
  assert.equal(barged + out.length, 0);
  m.setTutorSpeaking(false);
  feed(m, 1.0, 0.1);
  feed(m, 1.0, 0);
  assert.equal(out.length, 1);
});

test("speech in progress keeps recording when the tutor starts talking (not dropped, not mixed up)", () => {
  const r = recorder();
  const m = new MicListener(r.opts);
  (m as any).srcRate = RATE;
  feed(m, 1.0, 0);
  feed(m, 0.5, 0.1);
  m.setTutorSpeaking(true);
  assert.equal(r.dropped.length, 0, "the student's words are kept");
  m.setTutorSpeaking(false);
  feed(m, 0.5, 0.1);
  feed(m, 1.0, 0);
  assert.equal(r.done.length, 1);
  assert.ok(r.done[0].ms > 1000, `one utterance (${r.done[0].ms} ms)`);
});

test("mic stop mid-utterance reports it as dropped", () => {
  const r = recorder();
  const m = new MicListener(r.opts);
  (m as any).srcRate = RATE;
  feed(m, 1.0, 0);
  feed(m, 0.5, 0.1);
  m.stop();
  assert.equal(r.dropped.length, 1);
});
