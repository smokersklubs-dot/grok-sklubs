import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-lme-synthetic-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
const { rankNotes, searchNotes } = await import("../src/agent/recall.js");
const { users, bots, memories } = await import("../src/store.js");
const { q } = await import("../src/db.js");

const now = Date.UTC(2026, 11, 1);
const note = (id: string, text: string, age = 1, status: "active" | "archived" | "contested" = "active") => ({
  id, text, createdAt: now - age * 86400_000, status, confidence: "once" as const,
});
const corpus = [
  note("static", "Orion archive directory: /app/records."),
  note("pref", "Vega export preference: CSV, never PDF."),
  note("old", "Nova delivery address: building A.", 90, "archived"),
  note("new", "Nova delivery address: building B."),
  note("step1", "Atlas deployment workflow: validate the build."),
  note("step2", "Atlas deployment workflow: run the smoke test."),
  note("trap", "Helios import failure: semicolon delimiter required."),
  note("premise", "Lumen approval policy: two reviewers required."),
  note("uncertain", "Sirius release date: 9 December.", 1, "contested"),
  ...Array.from({length: 100}, (_, i) => note("filler"+i, " unrelated background record "+i)),
];
const cases = [
  {id:"static-recall", query:"Orion archive directory", expected:["static"]},
  {id:"preference", query:"Vega export preference", expected:["pref"]},
  {id:"knowledge-update", query:"Nova delivery address", expected:["new"]},
  {id:"multi-session-workflow", query:"Atlas deployment workflow", expected:["step1","step2"]},
  {id:"environment-gotcha", query:"Helios import failure", expected:["trap"]},
  {id:"premise-awareness", query:"Lumen approval policy", expected:["premise"]},
  {id:"contested-evidence", query:"Sirius release date", expected:["uncertain"]},
  {id:"abstention", query:"zqxwunknown", expected:[]},
];
test("synthetic LongMemEval-inspired retrieval baseline (not official benchmark or QA)", () => {
  let total=0, found=0, rr=0, correctEmpty=0;
  for (const c of cases) {
    const ranked=rankNotes(corpus,c.query,{now,limit:4});
    const ids=ranked.map(r=>r.note.id);
    assert.ok(!ids.includes("old"), "archived evidence must never return");
    if (c.id==="contested-evidence") assert.equal(ranked.find(r=>r.note.id==="uncertain")?.uncertain,true);
    if (!c.expected.length) { assert.deepEqual(ids,[]); correctEmpty++; continue; }
    total+=c.expected.length;
    found+=c.expected.filter(id=>ids.includes(id)).length;
    const pos=ids.findIndex(id=>c.expected.includes(id));
    rr+=pos<0?0:1/(pos+1);
    assert.ok(c.expected.every(id=>ids.includes(id)),c.id);
  }
  console.log(JSON.stringify({mode:"synthetic-native-retrieval",cases:cases.length,recallAt4:found/total,mrr:rr/(cases.length-1),correctEmpty}));
});
test("native database memory search cannot see another bot's synthetic records", () => {
  const a=users.create("memory-lab-a@example.test","Lab A","x","en");
  const b=users.create("memory-lab-b@example.test","Lab B","x","en");
  const first=bots.create(a.id,{name:"Lab A"});
  const second=bots.create(b.id,{name:"Lab B"});
  const own=memories.add(first.id,"Quasar project code ALPHA-81","chat");
  memories.add(second.id,"Quasar project code OTHER-92","chat");
  const before=q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c;
  const r=searchNotes(first.id,"Quasar project code");
  assert.ok(r.ids.includes(own.id));
  assert.doesNotMatch(r.content,/OTHER-92/);
  assert.equal(q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c,before);
});
