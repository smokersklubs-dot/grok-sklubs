import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import * as plan from '../src/lib/dictationPlan.ts';

// Drive the actual hook, replacing browser IO and React's hooks only. No ASR model/phone claim.
async function harness() {
  const refs=[], states=[], effects=[], memo=[]; let cursor=0, pending=[];
  const eq=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  const react={
    useRef(v){const i=cursor++; return refs[i]??=( {current:v});},
    useState(v){const i=cursor++; if(!(i in states))states[i]=v; return [states[i],x=>{states[i]=x;}];},
    useCallback(f,deps){const i=cursor++; if(!memo[i]||!eq(deps,memo[i].deps))memo[i]={deps,f};return memo[i].f;},
    useEffect(f,deps){const i=cursor++;if(!effects[i]||!eq(deps,effects[i].deps))pending.push(()=>{effects[i]?.cleanup?.();effects[i]={deps,cleanup:f()};});},
  };
  let resolveUpload, rejectUpload, stops=0, uploads=0; const texts=[], errors=[];
  class Recorder {static isTypeSupported(){return true;}state='inactive';mimeType='audio/webm';start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'])});this.onstop?.();}}
  class AC {async decodeAudioData(){return {numberOfChannels:1,sampleRate:16000,getChannelData:()=>new Float32Array(1600)};}async close(){}}
  const context={...react,...plan,console,Blob,Event,Float32Array,Uint8Array,DataView,Map,Date,Error,
    navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stops++;}}]})}},
    MediaRecorder:Recorder,window:{AudioContext:AC,setTimeout:()=>1,clearTimeout(){}},
    canRecognize:()=>false,createRecognition:()=>null,micErrorText:()=>null,t:x=>x,enc:encodeURIComponent,errText:e=>e.message,
    api:async()=>({status:{mode:'server',dictation:true}}),apiBlob:()=>{uploads++;return new Promise((a,b)=>{resolveUpload=a;rejectUpload=b;});},
  };
  const src=stripTypeScriptTypes(readFileSync(new URL('../src/lib/dictation.ts',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/\bexport /g,'');
  const use=vm.runInNewContext(src+';useDictation',context);
  const render=(id='a')=>{cursor=0;const h=use(id,'fr-FR',text=>texts.push([id,text]),e=>errors.push(e),()=>errors.push('unavailable')); for(const e of pending.splice(0))e();return h;};
  const tick=()=>new Promise(r=>setImmediate(r));
  let hook=render();await tick();
  return {render,tick,texts,errors,get stops(){return stops;},get uploads(){return uploads;},get hook(){return hook;},resolve:text=>resolveUpload({text}),reject:()=>rejectUpload(new Error('late error')),unmount(){for(const e of effects)e?.cleanup?.();}};
}
async function recording(){const h=await harness();h.hook.start();await h.tick();h.hook.stop();await h.tick();return h;}
test('cancel during server transcription ignores late text',async()=>{const h=await recording();h.hook.cancel();h.resolve('5000 personnes');await h.tick();assert.deepEqual(h.texts,[]);assert.ok(h.stops>0);});
test('switching bot cannot insert old dictation into new draft',async()=>{const h=await recording();h.render('b');h.resolve('850 euros');await h.tick();assert.deepEqual(h.texts,[]);});
test('unmount ignores late error',async()=>{const h=await recording();h.unmount();h.reject();await h.tick();assert.deepEqual(h.errors,[]);});
test('ordinary manual stop delivers one final without any send action',async()=>{const h=await recording();h.resolve('500, non, 5000 personnes.');await h.tick();assert.deepEqual(h.texts,[['a','500, non, 5000 personnes.']]);assert.equal(h.uploads,1);});
test('new recording after cancellation cannot be changed by previous final',async()=>{const h=await recording();h.hook.cancel();h.hook.start();await h.tick();h.resolve('ancienne phrase');await h.tick();assert.deepEqual(h.texts,[]);assert.equal(h.render().state,'recording');h.hook.cancel();});
