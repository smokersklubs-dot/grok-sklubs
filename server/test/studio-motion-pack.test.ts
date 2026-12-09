import assert from "node:assert/strict";
import {test} from "node:test";
import {compileMotionSequence} from "../src/studio-motion-sequence.js";
import {exportMotionPack,importMotionPack,validateMotionPack} from "../src/studio-motion-pack.js";
import {validLayers,type StudioLayer} from "../src/studiolayers.js";
import {validEffects} from "../src/studioeffects.js";
const ids=()=>{let n=0;return ()=>"id-"+ ++n;};
const make=()=>compileMotionSequence([{preset:"title-cinema",start:2,length:4},{preset:"list-flow",start:7,length:5}],15,[],ids()).layers;
test("motion pack preserves editable layer data and normalizes root timing",()=>{
 const source=make(),before=structuredClone(source),pack=exportMotionPack(source,15);
 assert.equal(pack.duration,10);assert.equal(pack.layers[0].start,0);
 let n=0;const imported=importMotionPack(JSON.parse(JSON.stringify(pack)),20,source,3,()=>"new-"+ ++n);
 assert.equal(imported.imported,source.length);assert.deepEqual(source,before);assert.equal(imported.layers[source.length].start,3);
 assert.deepEqual(imported.layers[source.length+1].keys,source[1].keys);
 assert.ok(validLayers(imported.layers,20,validEffects));assert.equal(imported.roots.length,2);
 assert.equal(new Set(imported.layers.map(l=>l.id)).size,imported.layers.length);
});

test("selected roots keep their children and reject child-only selection",()=>{
 const source=make(),pack=exportMotionPack(source,15,[source[0].id]);
 assert.equal(pack.duration,4);assert.ok(pack.layers.every(l=>l.id===source[0].id||l.parent===source[0].id));
 assert.throws(()=>exportMotionPack(source,15,[source[1].id]));
});
test("mask dependencies are remapped; missing dependency and cycles rejected",()=>{
 const layers:StudioLayer[]=[
 {id:"m",kind:"shape",shape:"ellipse",start:0,length:2},
 {id:"a",kind:"shape",shape:"rect",start:0,length:2,mask:"m"}
 ];
 const p=exportMotionPack(layers,2),result=importMotionPack(p,3,[],1,ids());
 assert.equal(result.layers[1].mask,result.layers[0].id);
 assert.throws(()=>exportMotionPack(layers,2,["a"]));
 assert.throws(()=>exportMotionPack([{...layers[0],mask:"a"},layers[1]],2),/Cyclic/);
});
test("reject executable metadata, foreign formats, nested unknown fields and time overflow",()=>{
 const p=exportMotionPack(make(),15);
 assert.throws(()=>validateMotionPack({...p,script:"alert(1)"}));
 assert.throws(()=>validateMotionPack({...p,format:"openmotion"}));
 const bad=structuredClone(p);Object.assign(bad.layers[0],{src:"https://example.test"});
 assert.throws(()=>validateMotionPack(bad));
 assert.throws(()=>importMotionPack(p,10,[],1,ids()));
 assert.throws(()=>importMotionPack(p,20,[],1,()=>"duplicate"));
});
test("preserves edited keyframes rather than rebuilding from preset metadata",()=>{
 const source=make();source[1].opacity=.42;source[1].keys=[{p:"opacity",t:0,v:.42},{p:"opacity",t:1,v:.8}];
 const p=exportMotionPack(source,15,[source[0].id]);
 const r=importMotionPack(p,5,[],0,ids());
 assert.equal(r.layers[1].opacity,.42);assert.deepEqual(r.layers[1].keys,source[1].keys);
});
