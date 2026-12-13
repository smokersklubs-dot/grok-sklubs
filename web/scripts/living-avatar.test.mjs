import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,writeFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { characterMissionState } from "../src/lib/characterState.ts";
import { COMPANION_IDS, COMPANION_SHAPES } from "../../server/src/companions.ts";
import { inspectGlb, inspectDirectory } from "../../scripts/companions/inspect-glb.mjs";

function glb(patch={}){
 const data={asset:{version:"2.0"},scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:4}],bufferViews:[{buffer:0,byteLength:4}],...patch};
 const src=Buffer.from(JSON.stringify(data)),json=Buffer.alloc(Math.ceil(src.length/4)*4,32);
 src.copy(json);
 const out=Buffer.alloc(12+8+json.length+8+4);
 out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
 out.writeUInt32LE(json.length,12);out.writeUInt32LE(0x4e4f534a,16);json.copy(out,20);
 out.writeUInt32LE(4,20+json.length);out.writeUInt32LE(0x004e4942,24+json.length);
 return out;
}
test("mission state never fabricates speech or celebration",()=>{
 assert.equal(characterMissionState("idle","working"),"working");
 assert.equal(characterMissionState("sleeping","working"),"working");
 assert.equal(characterMissionState("speaking","working"),"speaking");
 assert.equal(characterMissionState("euphoric","waiting"),"waiting");
 assert.equal(characterMissionState("idle","error"),"waiting");
 assert.equal(characterMissionState("idle","paused"),"sleeping");
 assert.equal(characterMissionState("idle","idle"),"idle");
 assert.equal(characterMissionState("thinking"),"thinking");
});
test("GLB preflight reports missing rig without claiming production qualification",()=>{
 const r=inspectGlb(glb());
 assert.equal(r.preflightPassed,true);assert.equal(r.productionQualified,false);
 assert.equal(r.missingClips.length,9);assert.equal(r.missingMorphs.length,7);
 assert.match(r.sha256,/^[a-f0-9]{64}$/);
});
test("GLB preflight rejects malformed containers and external references",()=>{
 const bad=glb();bad.writeUInt32LE(1,8);
 for(const b of [bad,Buffer.alloc(4),glb({buffers:[{byteLength:4,uri:"https://example.test/x"}]}),glb({extensionsRequired:["unqualified"]}),glb({bufferViews:[{buffer:0,byteLength:99}]}),glb({images:[{bufferView:0,mimeType:"image/svg+xml"}]})])assert.throws(()=>inspectGlb(b));
});
test("catalog audit counts existing art separately from inspected GLB models",t=>{
 const dir=mkdtempSync(join(tmpdir(),"sklubot-avatar-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const id=COMPANION_IDS[0];writeFileSync(join(dir,id+".glb"),glb());
 writeFileSync(join(dir,"unknown.glb"),glb());
 const report=inspectDirectory(dir);
 assert.equal(COMPANION_SHAPES.length,18);
 assert.equal(report.catalogImages,COMPANION_IDS.length);
 assert.equal(report.models.length,1);assert.equal(report.models[0].id,id);
 assert.equal(report.rejected.length,1);assert.equal(report.missing.length,COMPANION_IDS.length-1);
 assert.equal(report.productionQualified,false);
});


test("meshopt preflight checks compressed range and decoded budget without claiming decode",()=>{
 const ext={buffer:0,byteOffset:0,byteLength:4,count:2,byteStride:4,mode:"ATTRIBUTES"};
 const data={extensionsRequired:["EXT_meshopt_compression","KHR_mesh_quantization"],buffers:[{byteLength:4},{byteLength:8,extensions:{EXT_meshopt_compression:{fallback:true}}}],bufferViews:[{buffer:1,byteLength:8,extensions:{EXT_meshopt_compression:ext}}]};
 const r=inspectGlb(glb(data));assert.equal(r.requiresDecoder,true);
 assert.equal(r.decodedBytes,8);assert.equal(r.productionQualified,false);
 assert.throws(()=>inspectGlb(glb({...data,bufferViews:[{buffer:1,byteLength:8,extensions:{EXT_meshopt_compression:{...ext,byteLength:99}}}]})),/meshopt/);
});
test("shared shape LOD names are audited separately from illustrated variants",t=>{
 const dir=mkdtempSync(join(tmpdir(),"sklubot-avatar-lod-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(join(dir,"boule-01-mobile.glb"),glb());writeFileSync(join(dir,"boule-01-desktop.glb"),glb());
 const report=inspectDirectory(dir);assert.deepEqual(report.shapeLods.find(x=>x.shape==="boule").tiers.sort(),["desktop","mobile"]);
 assert.equal(report.models.length,2);assert.equal(report.rejected.length,0);
 assert.equal(report.missing.length,COMPANION_IDS.length);assert.equal(report.productionQualified,false);
});
