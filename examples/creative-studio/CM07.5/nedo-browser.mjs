// Isolated browser candidate, using reviewed local bundle of nedo-web-sim.
// No remote worker, arbitrary mesh, third-party URL or automatic server fallback.
export function parsePreview(raw){
 if(!raw||typeof raw!=="object"||Object.keys(raw).sort().join(",")!=="scene,segments,steps")throw Error("invalid preview");
 if(!["cloth","soft-body"].includes(raw.scene)||!Number.isInteger(raw.segments)||raw.segments<4||raw.segments>24||!Number.isInteger(raw.steps)||raw.steps<1||raw.steps>60)throw Error("preview bounds");
 return {...raw};
}
export async function inspectBrowser(gpu=globalThis.navigator?.gpu){
 if(!gpu)return {available:false,qualified:false,reason:"webgpu-unavailable"};
 try{
  const a=await gpu.requestAdapter();
  if(!a||a.limits.maxStorageBuffersPerShaderStage<8)return {available:false,qualified:false,reason:"adapter-limits"};
  return {available:true,qualified:false,fp16:a.features.has("shader-f16"),reason:"requires-solver-test"};
 }catch{return {available:false,qualified:false,reason:"adapter-failed"};}
}
export async function runPreview(lib,raw,signal){
 const p=parsePreview(raw);
 signal?.throwIfAborted();
 let world;
 try{
  world=await lib.createWorld({fixedDt:1/300,solverIterations:5,precision:"fp32"});
  signal?.throwIfAborted();
  const data=p.scene==="cloth"?lib.createClothGrid({width:.6,height:.6,segmentsX:p.segments,segmentsY:p.segments,center:[0,.6,0]}):lib.createTetBox({size:[.2,.2,.2],cells:[3,3,3],center:[0,.6,0]});
  await world.warmPipelines([p.scene==="cloth"?"cloth":"tet","selfContact"]);
  const body=p.scene==="cloth"?world.addCloth({positions:data.positions,triangles:data.triangles,material:{...lib.ClothPresets.cotton}}):world.addSoftBody({positions:data.positions,tetrahedra:data.tetrahedra,material:{...lib.SoftBodyPresets.jelly}});
  world.addCollider({type:"sphere",center:[0,.15,0],radius:.12});
  world.addCollider({type:"plane",normal:[0,1,0],offset:0});
  const initial=Float32Array.from(await body.readPositions());
  if(initial.length!==data.positions.length||!initial.every(Number.isFinite))throw Error("invalid initial mesh");
  for(let i=0;i<p.steps;i++){
   signal?.throwIfAborted();
   world.step(1);
   // Periodically yield and read GPU state; no unbounded animation loop.
   if(i%10===9)await body.readPositions();
  }
  const positions=Float32Array.from(await body.readPositions());
  signal?.throwIfAborted();
  if(positions.length!==initial.length||!positions.every(x=>Number.isFinite(x)&&Math.abs(x)<100))throw Error("invalid simulation output");
  let maxMovement=0;
  for(let i=0;i<positions.length;i++)maxMovement=Math.max(maxMovement,Math.abs(positions[i]-initial[i]));
  if(maxMovement<=1e-7)throw Error("no simulated motion");
  return {positions,triangles:p.scene==="cloth"?data.triangles:null,vertices:positions.length/3,steps:p.steps,maxMovement,engine:"nedo-webgpu-candidate",productionQualified:false};
 }finally{world?.dispose();}
}
