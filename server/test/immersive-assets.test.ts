import {test} from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {createHash} from "node:crypto";
import {identifyRaster,validateImageOptions,optimizeRaster,multiplyAlpha,applyAlphaMask,IMAGE_LIMITS} from "../src/immersive-assets.js";

async function source(w=4,h=2) {
  return sharp({create:{width:w,height:h,channels:4,background:{r:220,g:80,b:20,alpha:.5}}}).png().toBuffer();
}
test("raster signature whitelist excludes SVG, arbitrary bytes and oversized input",async()=>{
  assert.equal(identifyRaster(await source()),"png");
  for(const input of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),Buffer.alloc(30),Buffer.alloc(IMAGE_LIMITS.bytes+1)])assert.throws(()=>identifyRaster(input));
});
test("image options require bounded integer dimensions and quality",()=>{
  assert.equal(validateImageOptions({format:"webp",width:20,height:30}).quality,82);
  for(const o of [{format:"svg",width:1,height:1},{format:"png",width:0,height:1},{format:"png",width:4097,height:1},{format:"webp",width:1,height:1,quality:101}])assert.throws(()=>validateImageOptions(o as Parameters<typeof validateImageOptions>[0]));
});
test("resizes to fit, retains alpha and reports content digest",async()=>{
  const out=await optimizeRaster(await source(),{format:"webp",width:2,height:2});
  const m=await sharp(out.data).metadata();
  assert.equal(out.width,2);assert.equal(out.height,1);assert.equal(m.hasAlpha,true);
  assert.equal(out.bytes,out.data.length);assert.equal(out.sha256,createHash("sha256").update(out.data).digest("hex"));
});
test("does not enlarge tiny rasters and removes input EXIF",async()=>{
  const input=await sharp({create:{width:4,height:2,channels:3,background:"red"}}).jpeg().withMetadata({orientation:6}).toBuffer();
  const out=await optimizeRaster(input,{format:"png",width:100,height:100});
  const m=await sharp(out.data).metadata();assert.equal(m.width,2);assert.equal(m.height,4);assert.equal(m.exif,undefined);
});
test("AVIF encoding remains local and decodable",async()=>{
  const out=await optimizeRaster(await source(),{format:"avif",width:4,height:2});
  const m=await sharp(out.data).metadata();assert.equal(m.width,4);assert.equal(m.height,2);assert.equal(m.hasAlpha,true);
});
test("rejects malformed raster and unsupported input",async()=>{
  await assert.rejects(optimizeRaster(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]),{format:"png",width:2,height:2}));
  await assert.rejects(optimizeRaster(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),{format:"png",width:2,height:2}));
});
test("mask multiplication preserves RGB and existing alpha without mutation",()=>{
  const src=Buffer.from([1,2,3,200,4,5,6,128,7,8,9,255]);const mask=Uint8Array.from([0,128,255]);
  const out=multiplyAlpha(src,mask,3,1);assert.deepEqual([...out],[1,2,3,0,4,5,6,64,7,8,9,255]);assert.equal(src[3],200);
});
test("mask geometry validation rejects mismatch and excessive dimensions",()=>{
  assert.throws(()=>multiplyAlpha(Buffer.alloc(4),Uint8Array.of(0),2,1));
  assert.throws(()=>multiplyAlpha(Buffer.alloc(4),Uint8Array.of(0),8192,8192));
});
test("alpha mask is encoded as transparent PNG",async()=>{
  const input=await source(2,1);const out=await applyAlphaMask(input,Uint8Array.of(0,255),2,1);
  const raw=await sharp(out.data).ensureAlpha().raw().toBuffer();assert.equal(raw[3],0);assert.equal(raw[7],128);
  await assert.rejects(applyAlphaMask(input,Uint8Array.of(255,255),1,2),/does not match/);
});
