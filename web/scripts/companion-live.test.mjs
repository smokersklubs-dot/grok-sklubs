import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveLiveFrame} from '../src/components/companion3d/live-state.mjs';
import {LivingEngine} from '../../tools/character-lab/src/engine.mjs';
const botId='a',call={botId,status:'live',speaking:true};
test('real call takes priority over ordinary thinking; approval takes priority over speech',()=>{
 const readVoice=()=>({kind:'measured',level:.8});
 const f=resolveLiveFrame({botId,baseState:'thinking',call,readVoice});
 assert.deepEqual(f,{state:'speaking',rendererState:'speaking',level:.8,signal:'measured'});
 assert.deepEqual(resolveLiveFrame({botId,baseState:'thinking',awaiting:true,call,readVoice}),{state:'waiting',rendererState:'waiting',level:0,signal:'none'});
});
test('no audio from another bot, stale call, or muted non-speaking presentation',()=>{
 let reads=0;const readVoice=()=>{reads++;return {kind:'measured',level:1};};
 for(const c of [{...call,botId:'b'},{...call,status:'error'},{...call,status:'connecting'},{...call,speaking:false},null]){
  assert.equal(resolveLiveFrame({botId,baseState:'speaking',call:c,readVoice}).level,0);
 }assert.equal(reads,0);
});
test('voice kind is explicit and invalid or throwing audio cannot break the avatar',()=>{
 for(const kind of ['estimated','measured'])assert.equal(resolveLiveFrame({botId,baseState:'speaking',call,readVoice:()=>({kind,level:2})}).level,1);
 for(const readVoice of [()=>({kind:'measured',level:NaN}),()=>({kind:'none',level:.9}),()=>{throw Error('audio');}]){
  const f=resolveLiveFrame({botId,baseState:'speaking',call,readVoice});assert.equal(f.level,0);assert.equal(f.signal,'none');
 }
});
test('barge-in is time bounded and voice error only belongs to the affected bot',()=>{
 const c={...call,speaking:false,bargedAt:1000};
 assert.equal(resolveLiveFrame({botId,baseState:'listening',call:c,now:1100}).state,'interrupted');
 assert.equal(resolveLiveFrame({botId,baseState:'listening',call:c,now:2300}).state,'listening');
 assert.equal(resolveLiveFrame({botId,baseState:'idle',call:{...call,status:'error'}}).state,'error');
 assert.equal(resolveLiveFrame({botId:'b',baseState:'idle',call:{...call,status:'error'}}).state,'idle');
});
test('search and shell only reflect confirmed running activities, not guessed tasks',()=>{
 for(const k of ['searching','reading','browsing','shell']){
  const f=resolveLiveFrame({botId,baseState:'working',running:true,activityKind:k});
  assert.equal(f.state,k);assert.equal(f.rendererState,k==='shell'?'coding':'searching');
  assert.equal(resolveLiveFrame({botId,baseState:'idle',activityKind:k}).state,'idle');
 }assert.equal(resolveLiveFrame({botId,baseState:'working',running:true,activityKind:'fake'}).state,'working');
 assert.equal(resolveLiveFrame({botId,baseState:'happy'}).state,'happy');
});
test('every real presentation maps to a valid engine pose',()=>{
 const e=new LivingEngine(()=>.5);
 for(const baseState of ['idle','thinking','working','waiting','speaking','happy','sleeping','listening','euphoric']){
  const f=resolveLiveFrame({botId,baseState});e.setState(f.rendererState);e.setAudio(f.level);assert.ok(e.step(1/30).scale.every(Number.isFinite));
 }
});
test('blink preference prevents procedural blinks',()=>{
 const e=new LivingEngine(()=>0);for(let i=0;i<600;i++){const f=e.step(1/60,{blinkEnabled:false});assert.equal(f.eyeOpen,1);}
});
