import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStudioCube} from "../src/studio-cube.js";
import {validEffects,cleanEffects} from "../src/studioeffects.js";
import {replaceLayerTrack,bakeFixedMaskTrack} from "../src/studio-layer-track.js";
import {validLayers,type StudioLayer} from "../src/studiolayers.js";
import {applyOps} from "../src/studioops.js";
import type {StudioStory} from "../src/videostudio.js";
const cube="LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n";
test("strict cube data, exact lattice and normalized domain",()=>{
 const lut=parseStudioCube(cube);assert.equal(lut.size,2);assert.equal(lut.rgb.length,48);assert.equal(lut.rgb.slice(-6),"ffffff");
 const fx={id:"grade-custom",amount:1,seed:1,lut};assert.ok(validEffects([fx]));assert.deepEqual(cleanEffects([fx as any]),[fx]);
 assert.equal(validEffects([{id:"grade-custom",amount:1,seed:1}]),false);
 for(const invalid of [cube+"1 1 1",cube.replace("SIZE 2","SIZE 33"),cube.replace("0 0 0","NaN 0 0"),"DOMAIN_MIN -1 0 0\n"+cube,cube.replace("1 1 1","1 1 2"),"LUT_1D_SIZE 2\n"+cube])assert.throws(()=>parseStudioCube(invalid));
});
test("layer tracking replaces only position keys and preserves timeline",()=>{
 const l:StudioLayer={id:"m",kind:"shape",shape:"ellipse",start:0,length:3,keys:[{p:"opacity",t:0,v:.5},{p:"x",t:0,v:.2}]};
 const points=[{t:0,x:.1,y:.3},{t:2,x:.8,y:.7}];
 const keys=replaceLayerTrack(l,points);assert.equal(keys.length,5);assert.equal(keys[0].p,"opacity");assert.equal(l.keys?.length,2);
 assert.throws(()=>replaceLayerTrack(l,[points[1],points[0]]));assert.throws(()=>replaceLayerTrack(l,[points[0],{t:4,x:.5,y:.5}]));
 const target:StudioLayer={id:"t",kind:"shape",shape:"rect",start:0,length:3,mask:"m",maskFeather:.03};
 assert.ok(validLayers([l,target],3,validEffects));assert.equal(validLayers([l,{...target,maskFeather:.2}],3,validEffects),false);
 const s={title:"test",aspect:"wide",audio:"",offset:0,muted:true,scenes:[{text:"",style:"type",seconds:3,media:""}],layers:[l,target]} as StudioStory;
 const result=applyOps(s,[{op:"layer_track",id:"m",points}],()=>"new");assert.deepEqual(result.story.layers?.[0].keys,keys);
});

test("automatic mask track maps source centers through fixed cover and trimmed media clock",()=>{
 const l:StudioLayer={id:"m",kind:"shape",shape:"ellipse",start:7,length:.5,keys:[{p:"rotation",t:0,v:12}]};
 const seen=[[10,.4,.3],[10.167,.5,.5],[10.333,.6,.7]];
 const keys=bakeFixedMaskTrack(l,seen,[.5,1],{x:.5,y:.5},10);
 assert.equal(keys[0].p,"rotation");
 assert.equal(keys[1].t,0);
 assert.ok(Math.abs(Number(keys[1].v)-.3)<1e-8);
 assert.equal(keys[2].v,.3);
 assert.equal(keys[3].t,.167);
 assert.equal(keys[3].v,.5);
 assert.ok(Math.abs(Number(keys[5].v)-.7)<1e-8);
 assert.equal(l.keys?.length,1);
 // Edge-clamped cover, not an unconstrained centered crop.
 const edge=bakeFixedMaskTrack(l,[[10,.1,.3],[10.167,.2,.4],[10.333,.25,.5]],[.5,1],{x:0,y:.5},10);
 assert.equal(edge[1].v,.2);
});
test("automatic mask refuses occlusion, out-of-frame centers, missing time, nesting and quota overflow",()=>{
 const l:StudioLayer={id:"m",kind:"shape",shape:"ellipse",start:0,length:.5};
 const seen=[[0,.4,.3],[.167,.5,.5],[.333,.6,.7]];
 const run=(rows:number[][],layer=l)=>bakeFixedMaskTrack(layer,rows,[.5,1],{x:.5,y:.5},0);
 assert.throws(()=>run([[0,.4,.3],[.167,-1,-1],[.333,.6,.7]]),/lost/);
 assert.throws(()=>run([[0,.1,.3],[.167,.5,.5],[.333,.6,.7]]),/outside the crop/);
 assert.throws(()=>run([[0,.4,.3],[.333,.6,.7]]),/gap/);
 assert.throws(()=>run([[.167,.4,.3],[.333,.6,.7]]),/Incomplete/);
 assert.throws(()=>run(seen,{...l,parent:"g"}),/root shape/);
 assert.throws(()=>run(seen,{...l,ax:0}),/centered anchor/);
 assert.throws(()=>run(seen,{...l,length:1}),/Incomplete/);
 const tooMany=Array.from({length:49},(_,i)=>[i/6,.5,.5]);
 assert.throws(()=>run(tooMany,{...l,length:8}),/2–48/);
});
