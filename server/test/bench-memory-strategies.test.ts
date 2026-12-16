import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-memory-strategies-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
const { rankNotes, fuseRankings } = await import("../src/agent/recall.js");
const now = Date.UTC(2026, 11, 1);
const notes = [
  { id: "a", text: "Orion backup archive is in the silver cabinet.", createdAt: now-100 },
  { id: "b", text: "Vega export format is CSV.", createdAt: now-200 },
  { id: "c", text: "Nova deployment requires a smoke test.", createdAt: now-300 },
  { id: "d", text: "Nova deployment requires a rollback plan.", createdAt: now-400 },
  { id: "e", text: "Helios import uses semicolon delimiters.", createdAt: now-500 },
  { id: "f", text: "The automobile is parked in garage seven.", createdAt: now-600 },
  ...Array.from({length: 120}, (_, i) => ({id:"noise-"+i,text:"Unrelated fictional inventory entry "+i,createdAt:now-i})),
].map(n=>({...n,status:"active" as const,confidence:"once" as const}));
const cases = [
  { query:"Orion backup archive", gold:["a"], semantic:["a","b"] },
  { query:"Vega export format", gold:["b"], semantic:["b"] },
  { query:"Nova deployment requirements", gold:["c","d"], semantic:["d","c"] },
  { query:"Helios import delimiter", gold:["e"], semantic:["e"] },
  { query:"Where is my car?", gold:["f"], semantic:["f"] },
  { query:"zqxwunknown", gold:[], semantic:[] },
];
type Row = { query: string; gold: string[]; semantic: string[] };
function measure(name: string, search: (c: Row)=>string[]) {
  let total=0, found=0, reciprocal=0, answered=0, emptyCorrect=0, emptyTotal=0, chars=0;
  const times:number[]=[];
  for(const c of cases){
    const t=performance.now(), ids=search(c);
    times.push(performance.now()-t);
    assert.equal(new Set(ids).size,ids.length);
    assert.ok(ids.length<=4);
    chars+=ids.reduce((sum,id)=>sum+(notes.find(n=>n.id===id)?.text.length??0),0);
    if(!c.gold.length){emptyTotal++;emptyCorrect+=Number(ids.length===0);continue;}
    answered++;total+=c.gold.length;found+=c.gold.filter(id=>ids.includes(id)).length;
    const pos=ids.findIndex(id=>c.gold.includes(id));reciprocal+=pos<0?0:1/(pos+1);
  }
  times.sort((a,b)=>a-b);
  return {name,recallAt4:found/total,mrr:reciprocal/answered,emptyAccuracy:emptyCorrect/emptyTotal,
    evidenceChars:chars,p95Ms:times[Math.ceil(times.length*.95)-1],modelCalls:0};
}
test("compare retrieval strategies on identical synthetic evidence",()=>{
  const keyword=(c:Row)=>rankNotes(notes,c.query,{now,limit:4}).map(r=>r.note.id);
  const recent=measure("recency-only",()=>[...notes].sort((a,b)=>b.createdAt-a.createdAt).slice(0,4).map(n=>n.id));
  const native=measure("native-keyword",keyword);
  const hybrid=measure("native-RRF-with-scripted-semantic-input",c=>fuseRankings(keyword(c),c.semantic,4));
  console.log(JSON.stringify({mode:"synthetic-retrieval-only",semanticInput:"scripted oracle-like ranking; not real embeddings",cases:cases.length,results:[recent,native,hybrid]}));
  assert.ok(native.recallAt4>recent.recallAt4);
  assert.equal(native.emptyAccuracy,1);
  assert.equal(hybrid.recallAt4,1);
  assert.equal(hybrid.emptyAccuracy,1);
});
