import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PROFILE,ProfileHistory,validateProfile,parseProfile,serializeProfile} from '../src/profiles.mjs';
import {LEGACY_STATES,mapCharacterState,applyBotFrame} from '../src/live-adapter.mjs';
import {LivingEngine,STATES} from '../src/engine.mjs';
test('valid profile roundtrip',()=>assert.deepEqual(parseProfile(serializeProfile(DEFAULT_PROFILE)),DEFAULT_PROFILE));
test('reject unsupported, invalid, oversized and malicious profile fields',()=>{
 for(const patch of [{schemaVersion:3},{shape:'remote-model'},{color:'url(http://example.com)'},{energy:Infinity},{stiffness:0},{damping:29},{reducedMotion:'false'},{extra:'no'}])assert.throws(()=>validateProfile({...DEFAULT_PROFILE,...patch}));
 assert.throws(()=>parseProfile(' '.repeat(16385)));assert.throws(()=>parseProfile('{'));assert.throws(()=>parseProfile('{"__proto__":{}}'));
});
test('undo redo and new change clears redo',()=>{
 const h=new ProfileHistory();h.commit({...h.value,color:'#123456'});h.commit({...h.value,energy:.1});
 assert.equal(h.undo().energy,.65);assert.equal(h.redo().energy,.1);h.undo();h.commit({...h.value,energy:.9});assert.equal(h.canRedo,false);
 const copy=h.value;copy.energy=99;assert.equal(h.value.energy,.9);assert.equal(h.commit(h.value),false);
});
test('all current bot states map to engine states, unknown rejected',()=>{for(const state of LEGACY_STATES)assert.ok(STATES.includes(mapCharacterState(state)));assert.equal(mapCharacterState('waiting'),'waiting');assert.throws(()=>mapCharacterState('fake'));});
test('only the speaking bot receives its own voice level',()=>{const e=new LivingEngine();let reads=0;const levelSource=()=>{reads++;return .7;};let f=applyBotFrame(e,{botId:'a',voiceBotId:'b',state:'speaking',levelSource});assert.equal(f.level,0);assert.equal(reads,0);f=applyBotFrame(e,{botId:'a',voiceBotId:'a',state:'speaking',levelSource});assert.equal(f.level,.7);assert.equal(reads,1);f=applyBotFrame(e,{botId:'a',voiceBotId:'a',state:'waiting',levelSource});assert.equal(f.level,0);assert.equal(reads,1);});

test('legacy v1 profile migrates without losing values',()=>{const v1={schemaVersion:1,shape:'drop',material:'jelly',color:'#abcdef',personality:'calm',energy:.5,stiffness:90,damping:13,reducedMotion:true};const v2=parseProfile(JSON.stringify(v1));assert.equal(v2.schemaVersion,2);for(const key of Object.keys(v1).filter(k=>k!=='schemaVersion'))assert.equal(v2[key],v1[key]);assert.equal(v2.eyeStyle,'oval');assert.equal(v2.accessory,'none');});
test('factory fields have strict bounds and enums',()=>{for(const patch of [{lobes:6.2},{softness:1.1},{width:.7},{height:1.3},{depth:Infinity},{eyeSize:0},{eyeSpacing:2},{eyeColor:'red'},{accessory:'other'},{eyeStyle:'other'}])assert.throws(()=>validateProfile({...DEFAULT_PROFILE,...patch}));const p={...DEFAULT_PROFILE,shape:'ghost',material:'pearl',eyeStyle:'round',eyeColor:'#AABBCC',accessory:'halo',lobes:9};assert.equal(parseProfile(serializeProfile(p)).eyeColor,'#aabbcc');});
