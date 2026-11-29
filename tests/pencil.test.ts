import assert from "node:assert/strict";
import { test } from "node:test";
import { PALM_AFTER_PEN_MS, PALM_CONTACT_PX, PalmGuard, isInteractive, shouldCancelTouch } from "../src/doc/pencil.ts";

const stylus = { touchType: "stylus" } as unknown as Touch;
const finger = { touchType: "direct" } as unknown as Touch;
const el = (tag: string | null) => ({ closest: (sel: string) => (tag && sel.split(", ").some((s) => s.startsWith(tag)) ? {} : null) }) as unknown as EventTarget;
const button = el("button");
const canvas = el(null);

test("pencil drags are always cancelled (no selection, scroll or drag)", () => {
  assert.equal(shouldCancelTouch("touchmove", [stylus], canvas), true);
  assert.equal(shouldCancelTouch("touchmove", [stylus], button), true);
});

test("pencil press on canvas, page gaps or glass is cancelled, on a control it still clicks", () => {
  for (const type of ["touchstart", "touchend"]) {
    assert.equal(shouldCancelTouch(type, [stylus], canvas), true);
    assert.equal(shouldCancelTouch(type, [stylus], button), false);
    assert.equal(shouldCancelTouch(type, [stylus], el("label")), false);
  }
});

test("finger touches are never cancelled (native scroll, buttons, undo taps)", () => {
  for (const type of ["touchstart", "touchmove", "touchend"]) {
    assert.equal(shouldCancelTouch(type, [finger], canvas), false);
    assert.equal(shouldCancelTouch(type, [finger, finger], button), false);
  }
});

test("isInteractive tolerates non-elements", () => {
  assert.equal(isInteractive(null), false);
  assert.equal(isInteractive({} as EventTarget), false);
  assert.equal(isInteractive(button), true);
});

test("palm rejection: touches are ignored while the pencil writes", () => {
  const g = new PalmGuard();
  assert.equal(g.ignoreTouch(), false);
  g.penDown(1);
  assert.equal(g.ignoreTouch(), true);
  g.penUp(1, 1000);
  assert.equal(g.ignoreTouch(), false);
});

test("palm-sized contacts are ignored only after the pencil was used", () => {
  const g = new PalmGuard();
  assert.equal(g.ignoreTouch(PALM_CONTACT_PX + 20, 10), false);
  g.penDown(1);
  g.penUp(1, 0);
  assert.equal(g.ignoreTouch(PALM_CONTACT_PX + 20, 10), true);
  assert.equal(g.ignoreTouch(30, 30), false);
});

test("undo/redo taps: not during or right after a stroke", () => {
  const g = new PalmGuard();
  assert.equal(g.tapAllowed(5000), true);
  g.penDown(7);
  assert.equal(g.tapAllowed(5000), false);
  g.penUp(7, 5000);
  assert.equal(g.tapAllowed(5000 + PALM_AFTER_PEN_MS - 1), false);
  assert.equal(g.tapAllowed(5000 + PALM_AFTER_PEN_MS + 1), true);
  assert.equal(g.tapAllowed(4900), false);
  g.penUp(99, 999999);
  assert.equal(g.tapAllowed(5000 + PALM_AFTER_PEN_MS + 1), true);
});
