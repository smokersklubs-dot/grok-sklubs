import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRushPlan} from '../src/studio-cut-plan.js';
const file='uploads/rush.mp4',info={duration:90,hasAudio:true};
test('ordered cuts maintain paired audio/video and source offsets',()=>{const p=buildRushPlan(file,info,[{start:10,end:13},{start:1,end:3}],.6);assert.equal(p.duration,5);assert.deepEqual(p.scenes.map(s=>s.seconds),[3,2]);assert.equal(p.clips.length,4);for(let i=0;i<4;i+=2){const [v,a]=p.clips.slice(i,i+2);assert.equal(v.start,a.start);assert.equal(v.inPoint,a.inPoint);assert.equal(v.outPoint,a.outPoint);assert.equal(a.volume,.6);}assert.equal(p.clips[2].start,3);assert.equal(p.clips[2].inPoint,1);});
test('silent source creates visual tracks only',()=>assert.deepEqual(buildRushPlan(file,{...info,hasAudio:false},[{start:0,end:1}]).clips.map(c=>c.kind),['visual']));
test('invalid source, numbers and ranges rejected',()=>{for(const r of [[{start:-1,end:1}],[{start:1,end:1.1}],[{start:0,end:61}],[{start:89,end:91}],[{start:NaN,end:1}],[],Array(25).fill({start:0,end:1})])assert.throws(()=>buildRushPlan(file,info,r));assert.throws(()=>buildRushPlan('https://example.test/x.mp4',info,[{start:0,end:1}]));assert.throws(()=>buildRushPlan(file,info,[{start:0,end:1}],2));});
test('five minute and 48 clip limits are enforced',()=>{const p=buildRushPlan(file,info,Array(24).fill({start:0,end:1}));assert.equal(p.clips.length,48);assert.throws(()=>buildRushPlan(file,info,Array(6).fill({start:0,end:60})));});
test('source ranges are not mutated',()=>{const ranges=Object.freeze([Object.freeze({start:2,end:4})]);assert.equal(buildRushPlan(file,info,ranges).duration,2);});
