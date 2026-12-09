import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {inspectCreativeGLB} from "../src/creative-glb-inspect.js";
import {parseProduction3D,prepareProduction3D} from "../src/creative-production3d.js";
const folder=resolve(process.argv[2]??"cm064-artifacts"),asset=readFileSync(resolve(folder,"studio-asset.glb")),raw=JSON.parse(readFileSync(resolve(folder,"blender-plan.json"),"utf8"));
const inspected=await inspectCreativeGLB(asset),plan=parseProduction3D(raw);assert.equal(plan.assetSha256,inspected.sha256);assert.ok(inspected.meshes>0);assert.ok(inspected.animations>0);
const prepared=prepareProduction3D(plan,inspected);assert.ok(prepared.frames>0);
// A separate headless CPU fixture retains the asset identity while reducing render cost.
const first=plan.shots[0],cpu=parseProduction3D({...plan,renderer:"cycles",width:320,height:320,shots:[{...first,end:first.end}],rigTracks:[],faceTracks:[]});
writeFileSync(resolve(folder,"blender-cpu-plan.json"),JSON.stringify(cpu,null,2));
console.log(JSON.stringify({asset:inspected.sha256,meshes:inspected.meshes,animations:inspected.animations,shots:plan.shots.length,frames:prepared.frames,blenderExecuted:false}));
