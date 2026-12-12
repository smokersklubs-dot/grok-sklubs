import { test } from "node:test";
import assert from "node:assert/strict";
import { widgetSummary, parseWidgetShortcut, WIDGET_TTL_MS } from "../src/widgetSummary.ts";
const bots = {
  a: { kind: "agent", primary: true, unread: 2, portrait: "boule-violet", name: "Private name", token: "secret" },
  b: { kind: "agent", unread: 4, portrait: "cube-rose" },
  h: { kind: "agent", listHidden: true, unread: 99, portrait: "flamme-rose" },
  room: { kind: "room", unread: 30, portrait: "anneau-menthe" },
};
const portrait = (bot) => bot.portrait;
const lane = (thread, running, awaiting = null, startedAt = 50) => ({ thread, running, awaiting, startedAt });
test("real lanes, no double count, waiting priority, exclude hidden/room and unrelated live state", () => {
  const lives = { a: { ...lane(0, true), tasks: [lane(0, true), lane(1, true), lane(1, true, { reason: "private" })] }, b: lane(0, true, null, 100), h: lane(0, true), room: lane(0, true), unknown: lane(0, true) };
  assert.deepEqual(widgetSummary(bots, lives, portrait, 200), { version: 1, running: 2, waiting: 1, unread: 6, portraits: ["boule-violet", "cube-rose"], updatedAt: 200 });
});
test("no invented activity, idle primary portrait, empty and invalid clocks", () => {
  assert.deepEqual(widgetSummary(bots, {}, portrait, 300), { version: 1, running: 0, waiting: 0, unread: 6, portraits: ["boule-violet"], updatedAt: 300 });
  assert.equal(widgetSummary({}, {}, portrait, 300), null);
  assert.equal(widgetSummary(bots, {}, portrait, NaN), null);
});
test("snapshot never copies bot names, IDs, secrets, details or invalid image names", () => {
  const snapshot = widgetSummary({ a: { ...bots.a, portrait: "../private" } }, { a: { ...lane(0, true, { reason: "private" }), caption: "secret" } }, portrait, 300);
  assert.deepEqual(snapshot.portraits, []);
  assert.doesNotMatch(JSON.stringify(snapshot), /private|secret|name|token|botId/);
  assert.equal(WIDGET_TTL_MS, 900000);
});
test("widget shortcuts allow navigation only, not actions, arbitrary URLs or injected parameters", () => {
  for (const key of ["bots", "tasks", "inbox", "notifications"]) assert.equal(parseWidgetShortcut(`sklubot://widget/${key}`), key);
  for (const url of ["https://widget/tasks", "sklubot://widget/tasks?execute=1", "sklubot://widget/../inbox", "sklubot://stop/bot_1", "sklubot://widget/approve"]) assert.equal(parseWidgetShortcut(url), null);
});
