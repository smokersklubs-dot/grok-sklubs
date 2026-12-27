import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const src = readFileSync(new URL("../src/lib/dictation.ts", import.meta.url), "utf8");
// Run the real hook body with deterministic hook, microphone, and recognition boundaries.
test("a cancelled server dictation cannot publish a late phrase or finish the new draft", async () => {
const body=src.slice(src.indexOf("export function useDictation")).replace("export function","function");
const seen=[],done=[],errors=[],states=[],pending=[],clips=[];
const deps={
 useState:v=>[v,x=>states.push(x)],useRef:current=>({current}),useCallback:fn=>fn,useEffect:fn=>fn(),
 botVoiceStatus:async()=>({mode:"server",dictation:true}),dictationRoute:()=> "server",canRecognize:()=>false,canRecord:()=>true,browserBroken:false,
 window:{clearTimeout(){},clearInterval(){},setTimeout(){return 1},setInterval(){return 1}},useDictationPrefs:{getState:()=>({silenceMs:2000})},DictationSilence:class {},
 MAX_DICTATION_MS:20000,TICK_MS:250,MAX_RECORD_MS:60000,
 startClip:async()=>{const c={stop:async()=>new Blob(["fake"]),cancel(){this.cancelled=true},level:()=>1};clips.push(c);return c;},
 transcribeRecording:async()=>new Promise((resolve,reject)=>pending.push({resolve,reject})),errText:e=>String(e),t:x=>x
};
const use=Function(...Object.keys(deps),stripTypeScriptTypes(body,{mode:"transform"})+"\nreturn useDictation;")(...Object.values(deps));
const f=use("bot","fr-FR",(x,p)=>seen.push(x),x=>errors.push(x),()=>errors.push("unavailable"),x=>done.push(x));
const flush=()=>new Promise(r=>setImmediate(r));
await flush();f.start();await flush();f.stop();await flush();assert.equal(pending.length,1);
f.cancel();f.start();await flush();f.stop();await flush();assert.equal(pending.length,2);
pending[0].resolve("ancienne phrase");await flush();assert.deepEqual(seen,[]);assert.deepEqual(done,[]);
pending[1].resolve("nouvelle phrase");await flush();assert.deepEqual(seen,["nouvelle phrase"]);assert.deepEqual(done,[true]);assert.deepEqual(errors,[]);

});
test("stale permission and recognition callbacks cannot alter the latest dictation", async () => {
const body=src.slice(src.indexOf("export function useDictation")).replace("export function","function");
const seen=[],done=[],errors=[],states=[],pending=[],clips=[],permissions=[],recs=[];let route='server';
const deps={
 useState:v=>[v,x=>states.push(x)],useRef:current=>({current}),useCallback:fn=>fn,useEffect:fn=>fn(),
 botVoiceStatus:async()=>({mode:"server",dictation:true}),dictationRoute:()=>route,canRecognize:()=>false,canRecord:()=>true,browserBroken:false,
 window:{clearTimeout(){},clearInterval(){},setTimeout(){return 1},setInterval(){return 1}},useDictationPrefs:{getState:()=>({silenceMs:2000})},DictationSilence:class {},
 MAX_DICTATION_MS:20000,TICK_MS:250,MAX_RECORD_MS:60000,
 startClip:()=>new Promise(resolve=>permissions.push(()=>{const c={stop:async()=>new Blob(["fake"]),cancel(){this.cancelled=true},level:()=>1};clips.push(c);resolve(c)})),createRecognition:()=>{const r={start(){},stop(){},abort(){this.aborted=true}};recs.push(r);return r;},fallbackError:()=>false,micErrorText:x=>x,
 transcribeRecording:async()=>new Promise((resolve,reject)=>pending.push({resolve,reject})),errText:e=>String(e),t:x=>x
};
const use=Function(...Object.keys(deps),stripTypeScriptTypes(body,{mode:"transform"})+"\nreturn useDictation;")(...Object.values(deps));

const f=use("bot","zh-CN",(x,p)=>seen.push([x,!!p]),x=>errors.push(x),()=>errors.push("unavailable"),x=>done.push(x));const flush=()=>new Promise(r=>setImmediate(r));
await flush();f.start();f.cancel();f.start();assert.equal(permissions.length,2);
permissions[0]();await flush();assert.equal(clips[0].cancelled,true);
permissions[1]();await flush();f.stop();await flush();assert.equal(pending.length,1);pending[0].resolve("你好，世界。");await flush();assert.deepEqual(seen,[["你好，世界。",false]]);assert.deepEqual(done,[true]);
route="browser";f.start();const first=recs[0];f.cancel();f.start();const second=recs[1];const evt=(t,final)=>({resultIndex:0,results:[{0:{transcript:t},isFinal:final}]});
first.onresult(evt("ancien",true));first.onend();assert.deepEqual(seen,[["你好，世界。",false]]);assert.deepEqual(done,[true]);
second.onresult(evt("Hello",false));second.onresult(evt("Hello world!",true));second.onend();assert.deepEqual(seen,[["你好，世界。",false],["Hello",true],["Hello world!",false]]);assert.deepEqual(done,[true,true]);

});
