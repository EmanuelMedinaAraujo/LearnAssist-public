import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ReplyBubble, ReplySide, type ChromeProps } from "../src/components/chrome/parts.tsx";
import { historyToSend, historyToShow, MAX_HISTORY, newTurn, pushHistory } from "../src/tutor/session.ts";
import type { HistoryEntry } from "../shared/schema.ts";

const html = (reply: Parameters<typeof ReplyBubble>[0]["reply"]) => renderToStaticMarkup(<ReplyBubble reply={reply} dismissReply={() => {}} className="c1-reply" />);

test("streams sentences in, with a caret until the reply is done", () => {
  const live = html({ key: 1, sentences: ["Nice start.", "Which step are you least sure about?"], done: false });
  assert.match(live, /class="reply glass c1-reply"/);
  assert.equal(live.replace(/<[^>]+>/g, "").trim(), "Nice start. Which step are you least sure about?");
  assert.match(live, /aria-label="Close reply"/);
  assert.match(live, /class="caret"/);
  assert.ok(!html({ key: 1, sentences: ["Nice start."], done: true }).includes("caret"), "no caret once done");
});

test("nothing to show: no bubble", () => {
  assert.equal(html(null), "");
  assert.equal(html({ key: 2, sentences: [], done: false }), "");
});

test("feedback icon: only when the server has feedback on, under the bubble", () => {
  const base = { reply: { key: 1, sentences: ["Nice."], done: true }, dismissReply: () => {} } as unknown as ChromeProps;
  const off = renderToStaticMarkup(<ReplySide {...base} className="c1-side" />);
  assert.ok(!off.includes("feedback"), "no icon without the server flag");
  const on = renderToStaticMarkup(<ReplySide {...base} sendFeedback={() => {}} className="c1-side" />);
  assert.ok(on.indexOf("reply glass") < on.indexOf("btn feedback"), "icon comes after (below) the bubble");
  const onlyIcon = renderToStaticMarkup(<ReplySide {...({ ...base, reply: null } as ChromeProps)} sendFeedback={() => {}} className="c1-side" />);
  assert.ok(onlyIcon.includes("btn feedback") && !onlyIcon.includes("reply glass"), "the icon is there even before the first reply");
});

test("history panel replaces the bubble and lists every line", () => {
  const history: HistoryEntry[] = [
    { role: "student", text: "Is this right?" },
    { role: "tutor", text: "Look at line two.", interrupted: true },
    { role: "student", text: "Hmm.", addressed: false },
  ];
  const base = { reply: { key: 1, sentences: ["Nice."], done: true }, dismissReply: () => {}, history, toggleHistory: () => {} } as unknown as ChromeProps;
  const open = renderToStaticMarkup(<ReplySide {...base} historyOpen className="c1-side" />);
  assert.ok(!open.includes("reply glass"));
  for (const e of history) assert.ok(open.includes(e.text));
  assert.match(open, /interrupted/);
  assert.match(open, /line student aside/);
  assert.match(open, /aria-label="Close history"/);
});

test("the whole conversation is kept, the model gets the latest part, a streaming reply is shown", () => {
  let h: HistoryEntry[] = [];
  for (let i = 0; i < MAX_HISTORY + 5; i++) h = pushHistory(h, { role: "student", text: `q${i}` });
  assert.equal(h.length, MAX_HISTORY + 5);
  assert.equal(historyToSend(h).length, MAX_HISTORY);
  assert.equal(historyToSend(h)[0].text, "q5");
  const t = newTurn(1, "q0");
  t.entry = h[0];
  t.respond = true;
  t.sentences = ["Almost."];
  const view = historyToShow(h, [t]);
  assert.deepEqual(view.slice(0, 2).map((e) => e.text), ["q0", "Almost."]);
  t.finalized = true;
  assert.equal(historyToShow(h, [t]).length, h.length);
});
