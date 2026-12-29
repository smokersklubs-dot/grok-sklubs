import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseQualifiedModel, AUTO_BENCH_SUITE, AUTO_CASE_IDS } from "../src/agent/qualified-auto.js";
const now = 1760000000;
const row = (model: string, level="easy", run="run1", seconds=2, ts=now-20) => [level,...Object.keys(AUTO_CASE_IDS).filter(x=>x!==level)].flatMap(bucket=>AUTO_CASE_IDS[bucket as keyof typeof AUTO_CASE_IDS].map(mission=>({suite:AUTO_BENCH_SUITE,method:"conversation",model,level:bucket,run,mission,status:"succeeded",exact:true,seconds,ts})));
test("Auto uses a live permitted qualified model and measured latency, not price",()=>{
  assert.equal(chooseQualifiedModel(["slow","fast"], [...row("slow"),...row("fast","easy","run1",1)],"Bonjour",now),"fast");
  assert.equal(chooseQualifiedModel(["slow"], [...row("slow"),...row("fast","easy","run1",1)],"Bonjour",now),"slow");
});
test("Auto refuses unqualified, stale, wrong-domain and duplicate cases",()=>{
  assert.equal(chooseQualifiedModel(["fast"],row("fast").slice(0,4),"Bonjour",now),null);
  assert.equal(chooseQualifiedModel(["fast"],row("fast","easy","run1",1,now-8*86400),"Bonjour",now),null);
  assert.equal(chooseQualifiedModel(["fast"],row("fast","hard").filter(x=>x.level==="hard"),"Bonjour",now),null);
  assert.equal(chooseQualifiedModel(["fast"],row("fast").map(x=>({...x,mission:"same"})),"Bonjour",now),null);
});
test("a new failure or incomplete run blocks switching instead of cherry-picking",()=>{
  const latest = {...row("fast","easy","run2",1,now-1)[0],status:"failed",exact:null,seconds:null};
  assert.equal(chooseQualifiedModel(["fast"],[...row("fast"),latest],"Bonjour",now),null);
  const partial = row("fast","easy","run2",1,now-1).filter(x=>x.level==="easy");
  assert.equal(chooseQualifiedModel(["fast"],[...row("fast"),...partial],"Bonjour",now),null);
  assert.equal(chooseQualifiedModel(["fast"],[...row("fast"),{...row("fast","easy","run2",1,now-1)[0]}],"Bonjour",now),null);
});
test("hard requests prefer accuracy, then speed",()=>{
  const hard="Analyse et optimise cette architecture logicielle en détail, avec tests et preuves de validation.";
  const cheaper=row("fast","hard","run1",1);
  cheaper[0]!.exact=false;
  assert.equal(chooseQualifiedModel(["slow","fast"],[...row("slow","hard"),...cheaper],hard,now),"slow");
});

test("new partial campaign invalidates every difficulty; legacy case IDs cannot qualify",()=>{
  const latest = row("fast","normal","run2",1,now-1)[0]!;
  assert.equal(chooseQualifiedModel(["fast"],[...row("fast"),latest],"Bonjour",now),null);
  const partial = row("fast","easy","run2",1,now-1).filter(x=>x.level==="easy");
  assert.equal(chooseQualifiedModel(["fast"],[...row("fast"),...partial],"Bonjour",now),null);
  assert.equal(chooseQualifiedModel(["fast"],row("fast").map((x,i)=>({...x,mission:"easy-"+i})),"Bonjour",now),null);
});

test("an invalid newer result never revives a previous pass or blocks another model", () => {
  const prior = row("fast","easy","old",1);
  for (const bad of [{ status: null }, { level: "bad" }, { mission: null }, { run: null }]) {
    const broken = { ...row("fast","easy","new",1,now-1)[0], ...bad };
    assert.equal(chooseQualifiedModel(["fast"], [...prior, broken], "Bonjour", now), null);
    assert.equal(chooseQualifiedModel(["fast","slow"], [...prior, broken, ...row("slow")], "Bonjour", now), "slow");
    assert.equal(chooseQualifiedModel(["fast"], [...prior, { ...broken, ts: now-40 }], "Bonjour", now), "fast");
  }
});
