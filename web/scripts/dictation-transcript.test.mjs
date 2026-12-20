import { test } from 'node:test';
import assert from 'node:assert/strict';
// Transport-neutral prototype: no ASR quality, capture or integration claim.
let create;try{({createDictationTranscript:create}=await import('../../server/src/clientshared/dictationTranscript.ts'));}catch{}
const make=()=>{assert.equal(typeof create,'function','shared dictation session is not implemented');return create('session-a');};
const event=(segment,revision,text,final=false)=>({sessionId:'session-a',segment,revision,text,final});
test('partial replacement and final deduplication preserve words, not append deltas',()=>{const d=make();d.accept(event(0,0,'500'));d.accept(event(0,1,'500, non, 5000 personnes'));assert.equal(d.snapshot().text,'500, non, 5000 personnes');d.accept(event(0,2,'500, non, 5000 personnes.',true));d.accept(event(0,3,'500, non, 5000 personnes.',true));assert.equal(d.snapshot().text,'500, non, 5000 personnes.');});
test('finals arriving backwards are ordered and old provisional cannot overwrite final',()=>{const d=make();d.accept(event(1,2,'850 euros.',true));d.accept(event(0,3,'5000 personnes.',true));d.accept(event(0,1,'50 personnes'));assert.equal(d.snapshot().text,'5000 personnes. 850 euros.');});
test('stop waits for final end watermark including gaps, never sends a message',()=>{const d=make();d.accept(event(1,0,'Fin.',true));d.stop(1);assert.equal(d.snapshot().state,'draining');d.accept(event(0,0,'Début.',true));assert.equal(d.snapshot().state,'ready');assert.equal(d.snapshot().text,'Début. Fin.');});
test('silence can finish with no text; pauses alone never finish the session',()=>{const d=make();d.accept(event(0,0,'',true));assert.equal(d.snapshot().state,'listening');d.stop(0);assert.equal(d.snapshot().state,'ready');assert.equal(d.snapshot().text,'');});
test('cancel and stale session reject any late result',()=>{const d=make();assert.equal(d.accept({...event(0,1,'autre'),sessionId:'other'}),false);d.cancel();assert.equal(d.accept(event(0,2,'ancien',true)),false);assert.equal(d.snapshot().text,'');});
test('failure retains useful text and marks it incomplete, not ready',()=>{const d=make();d.accept(event(0,1,'5000 personnes.',true));d.accept(event(1,1,'850'));d.fail('disconnected');assert.equal(d.snapshot().state,'error');assert.equal(d.snapshot().text,'5000 personnes. 850');assert.equal(d.accept(event(1,2,'850 euros.',true)),false);});
test('reject malformed or oversized input rather than growing memory forever',()=>{const d=make();for(const e of [event(-1,0,'x'),event(0,-1,'x'),event(1.5,0,'x'),event(999999,0,'x'),event(0,0,'x'.repeat(20001))])assert.equal(d.accept(e),false);});

test('Unicode text is preserved literally across FR EN ZH and code-switch examples',()=>{for(const text of ['Réserve pour Zoé à 18 h 30.', 'Meet José at 6:30, not 6:15.', '明天下午三点见，预算是850元。', 'Demain, call Alex at five.']) {const d=make();d.accept(event(0,0,text,true));d.stop(0);assert.equal(d.snapshot().text,text);}});
