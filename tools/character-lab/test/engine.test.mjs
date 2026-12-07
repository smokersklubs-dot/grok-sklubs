import test from 'node:test';
import assert from 'node:assert/strict';
import {LivingEngine,STATES,PERSONALITIES,rms} from '../src/engine.mjs';
test('all states and personalities remain bounded and finite',()=>{
 const e=new LivingEngine(()=>.5);
 for(const p of Object.keys(PERSONALITIES)){e.setPersonality(p);for(const s of STATES){e.setState(s);e.impulse(1);e.setAudio(1);for(let i=0;i<120;i++){const f=e.step(1/60);assert.ok(f.scale.every(x=>Number.isFinite(x)&&x>0));assert.ok(Math.abs(f.scale.reduce((a,b)=>a*b,1)-1)<1e-10);assert.ok(f.eyeOpen>=.025);}}}
});
test('speech follows measured input and decays when interrupted',()=>{const e=new LivingEngine();e.setState('speaking');e.setAudio(.7);for(let i=0;i<60;i++)e.step(1/60);assert.ok(e.audio>.69);e.setState('interrupted');for(let i=0;i<60;i++)e.step(1/60);assert.ok(e.audio<.001);});
test('reduced motion removes wave and settles body',()=>{const e=new LivingEngine();e.setState('success');for(let i=0;i<180;i++)e.step(1/60,{reducedMotion:true});const f=e.step(1/60,{reducedMotion:true});assert.equal(f.wave,0);assert.ok(Math.abs(f.scale[1]-1)<.001);});
test('invalid input, empty and known RMS',()=>{const e=new LivingEngine();assert.throws(()=>e.setState('fake'));assert.throws(()=>e.setPersonality('fake'));assert.equal(rms([]),0);assert.equal(rms([.5,-.5]),.5);});

test('reduced motion is static across frames and impulses, with state-specific eyes',()=>{const e=new LivingEngine(()=>.5);e.setState('sleeping');e.impulse(1);const f=e.step(1/60,{reducedMotion:true});assert.deepEqual(f.scale,[1,1,1]);assert.equal(f.eyeOpen,.03);for(let i=0;i<600;i++){const n=e.step(1/60,{reducedMotion:true});assert.deepEqual(n.scale,f.scale);assert.equal(n.eyeOpen,f.eyeOpen);assert.equal(n.wave,0);assert.equal(n.touch,0);}e.setState('listening');assert.equal(e.step(1/60,{reducedMotion:true}).eyeOpen,1.08);});


test('autonomous glances are bounded, pointer wins, and reduced motion resets gaze',()=>{
 const e=new LivingEngine(()=>.9);let f;
 for(let i=0;i<360;i++)f=e.step(1/60);
 assert.ok(f.gaze[0]>.1&&f.gaze[0]<.5);
 e.setGaze(-1,.5);for(let i=0;i<60;i++)f=e.step(1/60);
 assert.ok(f.gaze[0]<-.7);
 e.clearGaze();for(let i=0;i<90;i++)f=e.step(1/60);
 assert.ok(f.gaze[0]>.1);
 for(let i=0;i<90;i++)f=e.step(1/60,{ambientEnabled:false});
 assert.ok(Math.abs(f.gaze[0])<.001);
 assert.deepEqual(e.step(1/60,{reducedMotion:true}).gaze,[0,0]);
});
test('body responds to amplitude and silence without inventing voice',()=>{
 const e=new LivingEngine(()=>.5);e.setState('speaking');let f;
 for(let i=0;i<90;i++)f=e.step(1/60,{energy:0,ambientEnabled:false});
 const quiet=f.scale[1];e.setAudio(.85);for(let i=0;i<90;i++)f=e.step(1/60,{energy:0,ambientEnabled:false});
 assert.ok(f.audio>.84&&f.scale[1]>quiet+.08);
 e.setAudio(0);for(let i=0;i<90;i++)f=e.step(1/60,{energy:0,ambientEnabled:false});
 assert.ok(f.audio<.001&&Math.abs(f.scale[1]-quiet)<.002);
});
