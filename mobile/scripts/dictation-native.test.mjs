import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const resolver=registerHooks({resolve(specifier,context,next){
  return next(specifier.endsWith("/clientshared/dictationTranscript") ? specifier+".ts" : specifier,context);
}});
const { startDictation, draftWithDictation } = await import("../src/voice/dictationNativeCore.ts");
resolver.deregister();

function harness(request) {
  const preview=[], final=[], errors=[], stops=[];
  const h=startDictation({sessionId:"test", request, onPreview:t=>preview.push(t),
    onFinal:t=>final.push(t), onError:e=>errors.push(e), release:()=>stops.push(true)});
  return {h,preview,final,errors,stops};
}
const tick=()=>new Promise(r=>setImmediate(r));
const chunk=(seconds)=>new Uint8Array(32000*seconds).fill(1);
test("Android makes an independent WAV, drains and commits one editable final draft",async()=>{
  const jobs=[];
  const x=harness(async (j,wav)=>{
    jobs.push(j); const v=new DataView(wav.buffer);
    assert.equal(v.getUint32(24,true),16000);
    assert.equal(v.getUint32(40,true),wav.length-44);
    return {...j,sessionId:"test",text:j.final?"bonjour à tous":"bonjour"};
  });
  x.h.audio(chunk(3)); await tick();
  assert.deepEqual(x.preview,["bonjour"]);
  x.h.stop(); await tick();
  assert.equal(x.stops.length,1); assert.deepEqual(x.final,["bonjour à tous"]);
  assert.deepEqual(jobs.map(j=>[j.segment,j.revision,j.final]),[[0,0,false],[0,1,true]]);
  assert.equal(draftWithDictation("Déjà",x.final[0]),"Déjà bonjour à tous");
});
test("A late response after cancellation never modifies the draft",async()=>{
  let complete;
  const x=harness(j=>new Promise(r=>{complete=()=>r({...j,sessionId:"test",text:"late"});}));
  x.h.audio(chunk(3)); x.h.cancel(); complete(); await tick();
  assert.deepEqual(x.preview,[]); assert.deepEqual(x.final,[]); assert.equal(x.stops.length,1);
});
test("a response for another session fails without a draft commit",async()=>{
  const x=harness(async j=>({...j,sessionId:"other",text:"wrong"}));
  x.h.audio(chunk(3)); await tick();
  assert.equal(x.errors.length,1); assert.deepEqual(x.final,[]); assert.equal(x.stops.length,1);
});
