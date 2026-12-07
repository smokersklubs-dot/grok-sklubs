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
