import assert from "node:assert/strict";
import {test} from "node:test";
import {motionRenderPlan,resolveMotionVoiceStarts} from "../src/studio-motion-production.js";
import {motionWorkerPayload} from "../src/studio-motion-worker.js";
import type {StudioLayer} from "../src/studiolayers.js";
import type {StudioStory} from "../src/videostudio.js";
const layer:StudioLayer={id:"a",kind:"shape",shape:"rect",start:0,length:1,x:.25,y:.5,w:.2,h:.3,fill:"#ff0000"};
const story={layers:[layer],scenes:[{seconds:1}]};
test("worker route is opt-in and bounded; unsupported graphics stay native",()=>{
 assert.ok(motionRenderPlan(story,1,1920,1080,30,true));
 assert.ok(motionRenderPlan(story,1,3840,2160,30,true));
 assert.equal(motionRenderPlan(story,1,1920,1080,30,false),null);
 assert.equal(motionRenderPlan(story,2,3840,2160,60,true),null);
 assert.equal(motionRenderPlan({...story,scenes:[{seconds:.5},{seconds:.5}]},1,1920,1080,30,true),null);
 for(const l of [{...layer,blend:"multiply"},{...layer,kind:"adjust"},{...layer,fill:"@1"},{...layer,pulse:.5}])
  assert.equal(motionRenderPlan({...story,layers:[l as StudioLayer]},1,1920,1080,30,true),null);
});
test("worker payload uses the same native pack and shipped graphics",()=>{
 const payload=motionWorkerPayload({...story,aspect:"wide"} as StudioStory,1,true);
 assert.ok(payload);
 assert.deepEqual(payload.pack.layers,[layer]);
 assert.match(payload.sources["worker.mjs"],/from "\.\/pack\.mjs"/);
 assert.match(payload.sources["runtime.ts"],/from "\.\/graphics\.mjs"/);
 assert.ok(payload.sources["graphics.mjs"].includes("drawLayers"));
});
test("composition starts can use verified transcript word times",()=>{
 const words=[{start:.2,end:.6,text:"Hello"},{start:.7,end:1,text:"world"}];
 const items=[{preset:"title-cinema",wordIndex:1,length:3},{preset:"title-cinema",start:0,length:3}];
 assert.deepEqual(resolveMotionVoiceStarts(items,words,5),[{preset:"title-cinema",start:.7,length:3},items[1]]);
 assert.throws(()=>resolveMotionVoiceStarts([{wordIndex:0,start:0}],words,5));
 assert.throws(()=>resolveMotionVoiceStarts([{wordIndex:2}],words,5));
 assert.throws(()=>resolveMotionVoiceStarts([{wordIndex:0}],undefined,5));
});
