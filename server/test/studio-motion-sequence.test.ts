import assert from "node:assert/strict";
import {test} from "node:test";
import {compileMotionSequence} from "../src/studio-motion-sequence.js";
import {motionPresets,buildPreset} from "../src/studiomotionpresets.js";
import {validLayers} from "../src/studiolayers.js";
import {validEffects} from "../src/studioeffects.js";
import {timelineComposition} from "../src/studiomotion.js";
import {applyOps} from "../src/studioops.js";
import type {StudioStory} from "../src/videostudio.js";
const safe={top:.09,bottom:.2,left:.05,right:.15};
const items=[
 {preset:"title-cinema",start:0,length:4,values:{title:"Demo",label:"Introduction"}},
 {preset:"list-flow",start:4,length:5,values:{items:["A","B","C"]}},
 {preset:"social-launch",start:9,length:4,values:{name:"Produit",message:"Essai",label:"Voir"}}
];
const ids=()=>{let i=0;return ()=>"g"+ ++i;};
test("CS03: all three native presets produce valid editable groups",()=>{
 for(const id of ["title-cinema","list-flow","social-launch"]){
  const built=buildPreset({id,start:0},"g",safe);
  assert.ok("layers" in built);assert.ok(validLayers(built.layers,10,validEffects));assert.equal(built.layers[0].preset?.id,id);
 }
 assert.equal(new Set(motionPresets.map(p=>p.id)).size,motionPresets.length);
});
test("CS03: composition sequence is deterministic and preserves existing layers",()=>{
 const original=buildPreset({id:"title-rise",start:0},"original",safe);
 assert.ok("layers" in original);const before=structuredClone(original.layers);
 const r=compileMotionSequence(items,13,original.layers,ids(),"reels");
 assert.deepEqual(r,compileMotionSequence(items,13,original.layers,ids(),"reels"));
 assert.deepEqual(original.layers,before);assert.deepEqual(r.layers.slice(0,before.length),before);
 assert.deepEqual(r.groups.map(g=>[g.start,g.end]),[[0,4],[4,9],[9,13]]);
 assert.ok(validLayers(r.layers,13,validEffects));
 assert.equal(compileMotionSequence(items,13,[],ids()).groups.length,3);
});
test("CS03: invalid compositions fail atomically without changing original",()=>{
 const existing:[]=[];
 for(const bad of [{preset:"unknown",start:0},{preset:"title-cinema",start:12,length:4},{preset:"title-cinema",start:0,length:.3},{preset:"title-cinema",start:0,values:{evil:"x"}},{preset:"title-cinema",start:0,place:"unknown"}]){
  assert.throws(()=>compileMotionSequence([...items,bad],13,existing,ids()));assert.deepEqual(existing,[]);
 }
 assert.throws(()=>compileMotionSequence(items,13,[],()=>"duplicate"));
});
test("CS03: short remaining duration fails instead of recursively rebuilding a preset",()=>{
 const s={title:"T",aspect:"wide",audio:"",offset:0,muted:false,scenes:[{text:"",seconds:2,media:"",style:"capture"}]} as StudioStory;
 assert.throws(()=>applyOps(s,[{op:"preset",preset:"title-cinema",start:1.5,length:4}],()=>"g"),/minimum entrance and exit|cannot fit/);
});
test("CS03: HyperFrames respects the selected export canvas and escapes text",()=>{
 const motion={type:"timeline" as const,start:1,end:5,title:"<script>bad()</script>",steps:["A","B"]};
 const html=timelineComposition(motion,"vertical",{width:1080,height:1920,fps:30});
 assert.match(html,/data-width="1080" data-height="1920" data-fps="30"/);
 assert.match(html,/data-duration="4"/);assert.match(html,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>/);
 assert.match(timelineComposition(motion,"wide"),/data-width="1280" data-height="720" data-fps="25"/);
 assert.throws(()=>timelineComposition(motion,"wide",{width:9000,height:720,fps:25}));
});
