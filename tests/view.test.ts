import assert from "node:assert/strict";
import { test } from "node:test";
import { lookingAt, shownShare, type Span } from "../src/doc/view.ts";

const PAGE = 1400;
const GAP = 24;
const pages = [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }];
const spansAt = (scroll: number, count = pages.length): Span[] =>
  Array.from({ length: count }, (_, i) => ({ top: i * (PAGE + GAP) - scroll, bottom: i * (PAGE + GAP) + PAGE - scroll }));
const view: Span = { top: 0, bottom: 1000 };

test("the first page is picked when it fills the view", () => {
  assert.equal(lookingAt(pages, spansAt(0), view, 0)?.id, 0);
});

test("a page beyond the first is picked after scrolling to it, even if page one was touched last", () => {
  for (const i of [1, 2, 3]) assert.equal(lookingAt(pages, spansAt(i * (PAGE + GAP) + 100), view, 0)?.id, i);
});

test("the page showing most of itself wins when two pages share the view", () => {
  assert.equal(lookingAt(pages, spansAt(PAGE - 300), view, 0)?.id, 1);
  assert.equal(lookingAt(pages, spansAt(PAGE - 700), view, 1)?.id, 0);
});

test("among equally shown pages the last touched one wins", () => {
  const small = [{ id: 0 }, { id: 7 }];
  const spans = [{ top: 0, bottom: 400 }, { top: 450, bottom: 850 }];
  assert.equal(lookingAt(small, spans, view, 7)?.id, 7);
  assert.equal(lookingAt(small, spans, view, 0)?.id, 0);
  assert.equal(lookingAt(small, spans, view, 99)?.id, 0);
});

test("page ids, not positions, are returned after inserted or deleted pages", () => {
  const mixed = [{ id: 0 }, { id: 5 }, { id: 2 }];
  assert.equal(lookingAt(mixed, spansAt(PAGE + GAP, 3), view, 0)?.id, 5);
});

test("pages that are not laid out yet count as not shown", () => {
  assert.equal(lookingAt(pages, [undefined, null, ...spansAt(2 * (PAGE + GAP)).slice(2)], view, 0)?.id, 2);
  assert.equal(lookingAt(pages, [], view, 3)?.id, 3);
  assert.equal(lookingAt([], [], view, 0), undefined);
});

test("shownShare measures against the smaller of page and view", () => {
  assert.equal(shownShare({ top: -2000, bottom: 2000 }, view), 1);
  assert.equal(shownShare({ top: 500, bottom: 700 }, view), 1);
  assert.equal(shownShare({ top: 900, bottom: 1300 }, view), 0.25);
  assert.equal(shownShare({ top: 1200, bottom: 1500 }, view), 0);
  assert.equal(shownShare({ top: 10, bottom: 10 }, view), 0);
});
