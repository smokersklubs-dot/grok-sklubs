// The « A travaillé … » chips (src/lib/workplan.ts): how long the bot worked on a turn, and what folds away.
import assert from "node:assert/strict";
import { test } from "node:test";

const { planWork } = await import("../src/lib/workplan.ts");

let seq = 0;
const row = (at, body) => ({ botId: "b", generation: 1, seq: ++seq, rev: 0, createdAt: at, body });
const user = (at, text) => row(at, { kind: "message", role: "user", text });
const bot = (at, text) => row(at, { kind: "message", role: "assistant", text });
const step = (at) => row(at, { kind: "step", callId: `c${seq}`, tool: "web_search", label: "Recherche", status: "done", args: {} });
const S = 1000, MIN = 60 * S;

test("a finished turn folds its steps into one chip before the reply, timed from the question to the reply", () => {
  seq = 0;
  const rows = [user(0, "Météo ?"), step(10 * S), step(50 * S), bot(95 * S, "Il fera beau.")];
  const { folded, chips } = planWork(rows, false);
  assert.deepEqual([...folded], [1, 2]);
  const chip = chips.get(3);
  assert.equal(chip.steps, 2);
  assert.equal(chip.ms, 95 * S);
});

test("prod audit P10: a bot message much later in the same turn does not stretch the time (1 min 35 s, not 31 min)", () => {
  seq = 0;
  const rows = [user(0, "Météo ?"), step(10 * S), step(50 * S), bot(95 * S, "Il fera beau."), bot(31 * MIN + 24 * S, "Le studio est ouvert.")];
  const { chips } = planWork(rows, false);
  const [chip] = [...chips.values()];
  assert.equal(chip.ms, 95 * S, "ends with the first reply after the last step");
  assert.equal(chip.steps, 2);
});

test("the turn still running is left as it is, and a turn without steps has no chip", () => {
  seq = 0;
  assert.equal(planWork([user(0, "Salut"), bot(2 * S, "Bonjour")], false).chips.size, 0);
  const live = planWork([user(0, "Météo ?"), step(10 * S)], true);
  assert.equal(live.chips.size, 0);
  assert.equal(live.folded.size, 0);
});

test("quiet background receipts never enter the visible projection, but actionable warnings remain", async () => {
  const { shown } = await import("../src/lib/workplan.ts");
  const quiet = row(10 * MIN, { kind:"event",event:"progress",quiet:true,text:"Memory compaction receipt" });
  assert.equal(shown(quiet,false),false);
  assert.equal(shown(quiet,true),false);
  assert.equal(shown(row(10 * MIN,{...quiet.body,tone:"warn",text:"Action needed"}),true),true);
  assert.equal(shown(row(10 * MIN,{kind:"event",event:"progress",text:"Meaningful update"}),true),true);
});
