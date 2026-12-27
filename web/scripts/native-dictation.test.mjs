import { NativeDictation, cancelActiveDictation, dictationActive, appendDictationText } from "../../mobile/src/voice/dictation.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
const delay=()=>new Promise(r=>setImmediate(r));
function rig() {
  let pcm, failure, stopped=0, started=0, valid=true, allowed=true;
  const texts=[],states=[],errors=[],requests=[],timers=new Map();let tid=0;
  let permission=Promise.resolve("granted");
  const d={
    active:()=>valid,
    available:async()=>allowed,
    permission:()=>permission,
    begin(fn,fail){started++;pcm=fn;failure=fail;return ()=>{stopped++;pcm=undefined;}},
    transcribe:(wav)=>new Promise((resolve,reject)=>requests.push({wav,resolve,reject})),
    state:x=>states.push(x),
    text:x=>texts.push(x),error:x=>errors.push(x),
    setTimer(fn,ms){timers.set(++tid,{fn,ms});return tid;},clearTimer(id){timers.delete(id);}
  };
  const controller=new NativeDictation(d);
  return {controller,texts,states,errors,requests,timers,frame:(n=1,level=0.1)=>{for(let i=0;i<n;i++)pcm?.(new Uint8Array(640),level)},stopped:()=>stopped,started:()=>started,disallow:()=>allowed=false,invalidate:()=>valid=false,permission:x=>permission=x,fail:()=>failure?.()};
}
test("native dictation serial PCM chunks, no automatic send, final punctuation kept",async()=>{
 const s=rig();await s.controller.start();s.frame(100,0.1);s.frame(30,0);
 await delay();assert.equal(s.requests.length,1);const w=s.requests[0].wav;assert.equal(w.length,44+130*640);const dv=new DataView(w.buffer,w.byteOffset);assert.equal(dv.getUint32(24,true),16000);assert.equal(dv.getUint32(40,true),130*640);
 s.frame(100,0.1);s.frame(30,0);await delay();assert.equal(s.requests.length,1);s.requests[0].resolve("Bonjour, merci !");await delay();assert.deepEqual(s.texts,["Bonjour, merci !"]);assert.equal(s.requests.length,2);
 const stop=s.controller.stop();s.requests[1].resolve("你好，世界。");await stop;assert.deepEqual(s.texts,["Bonjour, merci !","你好，世界。"]);assert.equal(s.stopped(),1);assert.equal(s.states.at(-1),"idle");
});
test("cancel while STT pending, then another call owns audio; stale result cannot write",async()=>{
 const s=rig();await s.controller.start();s.frame(100);s.frame(30,0);await delay();cancelActiveDictation();assert.equal(s.stopped(),1);s.requests[0].resolve("old");await delay();assert.deepEqual(s.texts,[]);assert.equal(s.states.at(-1),"idle");assert.equal(dictationActive(),false);
});
test("cancel permission prompt; no stale microphone claim, deny and unavailable fail closed",async()=>{
 const s=rig();let resolve;s.permission(new Promise(r=>resolve=r));const start=s.controller.start();await delay();cancelActiveDictation();resolve("granted");await start;assert.equal(s.started(),0);
 const denied=rig();denied.permission(Promise.resolve("denied"));await denied.controller.start();assert.equal(denied.started(),0);assert.equal(denied.errors.length,1);
 const no=rig();no.disallow();await no.controller.start();assert.equal(no.started(),0);assert.equal(no.errors.length,1);
});
test("max duration bounds silent capture and preserves exclusive ownership",async()=>{
 const s=rig();await s.controller.start();const other=rig();await other.controller.start();assert.equal(other.started(),0);
 const cap=[...s.timers.values()].find(x=>x.ms===120000);assert.ok(cap);cap.fn();await delay();assert.equal(s.stopped(),1);assert.equal(s.states.at(-1),"idle");
});

test("preserves FR/EN punctuation and Chinese composition and rejects stale account results",async()=>{
 assert.equal(appendDictationText("Bonjour","merci !","fr-FR"),"Bonjour merci !");
 assert.equal(appendDictationText("Hello","world!","en-US"),"Hello world!");
 assert.equal(appendDictationText("你好，","世界。","zh-CN"),"你好，世界。");
 const s=rig();await s.controller.start();s.frame(100);s.frame(30,0);await delay();s.invalidate();s.controller.cancel();s.requests[0].resolve("ne pas publier");await delay();assert.deepEqual(s.texts,[]);assert.equal(dictationActive(),false);
});
