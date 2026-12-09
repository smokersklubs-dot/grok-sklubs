import {test} from "node:test";
import assert from "node:assert/strict";
import {audioFadeLevel,validClips} from "../src/studioclips.js";
import {buildRushPlan,buildMultiRushPlan} from "../src/studio-cut-plan.js";
const clip={id:"audio",kind:"audio",name:"Sound",path:"audio/test.wav",start:0,inPoint:0,outPoint:2};
test("old projects retain unity gain and fades use timeline time",()=>{
 assert.ok(validClips([clip]));assert.equal(audioFadeLevel(2,1),1);
 assert.equal(audioFadeLevel(2,0,.2,.3),0);assert.equal(audioFadeLevel(2,.1,.2,.3),.5);assert.equal(audioFadeLevel(2,1,.2,.3),1);assert.equal(audioFadeLevel(2,2,.2,.3),0);
});
test("overlapping fades scale proportionally after trim",()=>{
 assert.equal(audioFadeLevel(.5,.25,1,1),1);assert.equal(audioFadeLevel(.5,.125,1,1),.5);assert.equal(audioFadeLevel(.5,1,1,1),0);
});
test("reject visual, invalid and excessive fades",()=>{
 assert.ok(validClips([{...clip,fadeIn:.03,fadeOut:5}]));
 for(const v of [-1,6,NaN,Infinity,"1"])assert.equal(validClips([{...clip,fadeIn:v}]),false);
 assert.equal(validClips([{...clip,kind:"visual",path:"uploads/test.mp4",fadeIn:.03}]),false);
});
test("new montage boundary fade only affects paired audio tracks",()=>{
 const file="uploads/test.mp4",info={duration:5,hasAudio:true};
 const p=buildRushPlan(file,info,[{start:0,end:1}],1,.03);
 assert.equal(p.clips[0].fadeIn,undefined);assert.equal(p.clips[1].fadeIn,.03);assert.equal(p.clips[1].fadeOut,.03);
 const m=buildMultiRushPlan(new Map([[file,info]]),[{file,start:1,end:3}],.03);assert.equal(m.clips[1].fadeOut,.03);
 assert.throws(()=>buildRushPlan(file,info,[{start:0,end:1}],1,.5));
 assert.equal(buildRushPlan(file,info,[{start:0,end:1}]).clips[1].fadeIn,undefined);
});
