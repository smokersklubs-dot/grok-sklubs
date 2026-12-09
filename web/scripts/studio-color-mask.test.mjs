import assert from "node:assert/strict";
import {test} from "node:test";
import {buildSync} from "esbuild";
import {fileURLToPath} from "node:url";
import {mustRun} from "./require-env.mjs";
let chromium=null;
try{({chromium}=await import("playwright"));}catch{}
const entry=buildSync({stdin:{contents:'export {studioRoiFromPoints,validStudioRoi} from "./studioRoi.ts"; export {parseStudioCube} from "../../../server/src/studio-cube.ts"; export {drawLayers} from "./studioLayers.ts"; export {compositeStylized} from "./studioStylized.ts"; export {applyEffect} from "./studioEffects.ts";',resolveDir:fileURLToPath(new URL("../src/lib/",import.meta.url)),sourcefile:"advanced-color-mask.ts"},bundle:true,write:false,format:"esm",platform:"browser",target:"es2022"}).outputFiles[0].text;
test("real Chromium: moving masks, feathering, inversion, custom LUT and transition endpoints", {skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium&&"Playwright missing"),timeout:120_000},async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  const report=await page.evaluate(async src=>{
   const {drawLayers,compositeStylized,applyEffect,parseStudioCube,studioRoiFromPoints,validStudioRoi}=await import(src);
   const roi=studioRoiFromPoints({x:.75,y:.8},{x:.25,y:.3});
   const roiChecks=[validStudioRoi(roi),validStudioRoi(studioRoiFromPoints({x:-.2,y:.2},{x:.3,y:.5})),validStudioRoi(studioRoiFromPoints({x:.2,y:.2},{x:.21,y:.21})),validStudioRoi(studioRoiFromPoints({x:0,y:0},{x:1,y:1}))];
   const parsed=parseStudioCube("LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1");
   let invalid=false;try{parseStudioCube("LUT_3D_SIZE 33");}catch{invalid=true;}
   const W=160,H=100;
   const canvas=()=>Object.assign(document.createElement("canvas"),{width:W,height:H});
   const c=canvas(),ctx=c.getContext("2d");
   const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);
   const mask={id:"m",kind:"shape",shape:"rect",start:0,length:3,x:.25,y:.5,w:.25,h:.6,fill:"#ffffff",keys:[{p:"x",t:0,v:.25,e:"linear"},{p:"x",t:2,v:.75,e:"linear"}]};
   const target={id:"t",kind:"shape",shape:"rect",start:0,length:3,x:.5,y:.5,w:1,h:1,fill:"#ff0000",mask:"m"};
   const frame=(time,extra={})=>{ctx.clearRect(0,0,W,H);drawLayers(ctx,[mask,{...target,...extra}],{time},W,H);return ctx.getImageData(0,0,W,H).data;};
   frame(0);const left=[pixel(40,50),pixel(120,50)];
   frame(2);const right=[pixel(40,50),pixel(120,50)];
   frame(0,{maskInvert:true});const inverted=[pixel(40,50),pixel(120,50)];
   frame(0,{maskFeather:.05});const feather=[pixel(19,50),pixel(20,50),pixel(40,50),pixel(100,50)];
   const first=Array.from(frame(1,{maskFeather:.05}));frame(2);const repeated=Array.from(frame(1,{maskFeather:.05}));
   ctx.clearRect(0,0,W,H);ctx.fillStyle="#204080";ctx.fillRect(0,0,W/2,H);
   const lut={size:2,rgb:["ffffff","00ffff","ff00ff","0000ff","ffff00","00ff00","ff0000","000000"].join("")};
   applyEffect(ctx,{id:"grade-custom",amount:1,seed:1,lut},W,H,0);
   const grade=[pixel(10,10),pixel(120,10)];
   const from=canvas(),to=canvas();from.getContext("2d").fillStyle="#ff0000";from.getContext("2d").fillRect(0,0,W,H);to.getContext("2d").fillStyle="#0000ff";to.getContext("2d").fillRect(0,0,W,H);
   const transitions=[];
   for(const kind of ["sweep","soft-reveal"]){
    const sample=p=>{ctx.clearRect(0,0,W,H);compositeStylized(ctx,kind,p,from,to,W,H,7);return [pixel(2,50),pixel(80,50),pixel(157,50)];};
    transitions.push({kind,start:sample(0),mid:sample(.5),end:sample(1)});
   }
   return {roi,roiChecks,parsed,invalid,left,right,inverted,feather,deterministic:first.every((v,i)=>v===repeated[i]),grade,transitions};
  },"data:text/javascript;base64,"+Buffer.from(entry).toString("base64"));
  assert.equal(report.roi.x,.25);assert.equal(report.roi.y,.3);assert.equal(report.roi.w,.5);assert.equal(report.roi.h,.5);assert.deepEqual(report.roiChecks,[true,true,false,false]);
  assert.equal(report.parsed.size,2);assert.equal(report.parsed.rgb.length,48);assert.equal(report.invalid,true);
  assert.deepEqual(report.left,[[255,0,0,255],[0,0,0,0]]);
  assert.deepEqual(report.right,[[0,0,0,0],[255,0,0,255]]);
  assert.deepEqual(report.inverted,[[0,0,0,0],[255,0,0,255]]);
  assert.ok(report.feather[0][3]>0&&report.feather[0][3]<255,JSON.stringify(report.feather));
  assert.ok(report.feather[1][3]>0&&report.feather[1][3]<255,JSON.stringify(report.feather));
  assert.ok(report.feather[2][3]>240&&report.feather[3][3]===0,JSON.stringify(report.feather));
  assert.equal(report.deterministic,true);
  assert.deepEqual(report.grade,[[223,191,127,255],[0,0,0,0]]);
  for(const tr of report.transitions){
   assert.ok(tr.start.every(p=>p.join(",")==="255,0,0,255"),JSON.stringify(tr));
   assert.ok(tr.end.every(p=>p.join(",")==="0,0,255,255"),JSON.stringify(tr));
   assert.deepEqual(tr.mid[0],[0,0,255,255]);assert.deepEqual(tr.mid[2],[255,0,0,255]);
   if(tr.kind==="soft-reveal")assert.ok(tr.mid[1][0]>0&&tr.mid[1][2]>0,JSON.stringify(tr));
  }
  console.log("Verified moving feathered/inverted masks, LUT alpha and transition endpoints");
 }finally{await browser.close();}
});
