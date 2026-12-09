import assert from "node:assert/strict";
import {test} from "node:test";
import {buildSync} from "esbuild";
import {fileURLToPath} from "node:url";
import {mustRun} from "./require-env.mjs";
let chromium=null;
try{({chromium}=await import("playwright"));}catch{}
const entry=buildSync({stdin:{contents:'export {applyEffect} from "./studioEffects.ts";export * from "./studioGpuEffects.ts";',resolveDir:fileURLToPath(new URL("../src/lib/",import.meta.url)),sourcefile:"gpu-qualification.ts"},bundle:true,write:false,format:"esm",platform:"browser",target:"es2022"}).outputFiles[0].text;
test("real WebGL2 color shader preserves alpha and matches the canonical CPU path", {skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium&&"Playwright missing"),timeout:120_000},async()=>{
 const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 try{
  const page=await browser.newPage();
  const result=await page.evaluate(async src=>{
   const {applyEffect,tryGpuColorEffect,setStudioGpuEffectsEnabled,resetStudioGpuEffects,gpuColorIds}=await import(src);
   const w=96,h=64,c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");
   const seed=ctx.createImageData(w,h);
   for(let i=0;i<seed.data.length;i+=4){const j=i/4;seed.data[i]=(j*37)%256;seed.data[i+1]=(j*73)%256;seed.data[i+2]=(j*131)%256;seed.data[i+3]=j%7===0?0:j%5===0?128:255;}
   const draw=()=>ctx.putImageData(seed,0,0),read=()=>Array.from(ctx.getImageData(0,0,w,h).data);
   const comparisons=[];
   for(const id of gpuColorIds){
    for(const amount of [.15,.5,1]){
     draw();setStudioGpuEffectsEnabled(false);applyEffect(ctx,{id,amount,seed:1,color:"#ffb36b"},w,h,0);const cpu=read();
     draw();setStudioGpuEffectsEnabled(true);const used=tryGpuColorEffect(ctx,id,w,h,amount,[255,179,107]);const gpu=read();
     let maxOpaque=0,maxPartial=0,alpha=true;
     for(let i=0;i<gpu.length;i++){if(i%4===3){alpha&&=cpu[i]===gpu[i];continue;}if(cpu[i-i%4+3]===255)maxOpaque=Math.max(maxOpaque,Math.abs(cpu[i]-gpu[i]));else maxPartial=Math.max(maxPartial,Math.abs(cpu[i]-gpu[i]));}
     comparisons.push({id,amount,used,maxOpaque,maxPartial,alpha});
     draw();applyEffect(ctx,{id,amount,seed:1,color:"#ffb36b"},w,h,0);const routed=read();
     if(!routed.every((v,i)=>v===gpu[i]))throw Error("Shared renderer did not use the qualified shader");
    }
   }
   resetStudioGpuEffects();
   draw();const before=read();const disabled=tryGpuColorEffect(ctx,"contrast",w,h,.5,[255,179,107]);const unchanged=read().every((v,i)=>v===before[i]);
   const original=document.createElement.bind(document);
   document.createElement=(...args)=>{const el=original(...args);if(args[0]==="canvas"){const get=el.getContext.bind(el);el.getContext=(kind,...opts)=>kind==="webgl2"?null:get(kind,...opts);}return el;};
   setStudioGpuEffectsEnabled(true);draw();const unavailable=tryGpuColorEffect(ctx,"contrast",w,h,.5,[255,179,107]);applyEffect(ctx,{id:"contrast",amount:.5,seed:1},w,h,0);const fallback=read();
   document.createElement=original;resetStudioGpuEffects();draw();applyEffect(ctx,{id:"contrast",amount:.5,seed:1},w,h,0);const canonical=read();
   return {comparisons,disabled,unchanged,unavailable,fallbackMatches:fallback.every((v,i)=>v===canonical[i])};
  },"data:text/javascript;base64,"+Buffer.from(entry).toString("base64"));
  for(const item of result.comparisons){assert.ok(item.used,JSON.stringify(item));assert.ok(item.alpha,JSON.stringify(item));assert.ok(item.maxOpaque<=1,JSON.stringify(item));assert.ok(item.maxPartial<=2,JSON.stringify(item));}
  assert.equal(result.disabled,false);assert.equal(result.unchanged,true);assert.equal(result.unavailable,false);assert.equal(result.fallbackMatches,true);
  console.log("WebGL2 parity:",JSON.stringify(result.comparisons));
 }finally{await browser.close();}
});
