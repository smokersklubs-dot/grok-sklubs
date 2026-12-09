import {test} from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {ImmersiveLibrary,VisualLibraryError} from "../src/immersive-library.js";
const opts={format:"png" as const,width:8,height:8};
const source=()=>sharp({create:{width:4,height:2,channels:4,background:{r:200,g:40,b:60,alpha:1}}}).png().toBuffer();
const status=(n:number)=>(e:unknown)=>e instanceof VisualLibraryError&&e.status===n;
test("isolated ownership across list, read, delete and mask",async()=>{
 const lib=new ImmersiveLibrary(),a=await lib.upload("a",await source(),opts);
 assert.equal(lib.list("a").length,1);assert.deepEqual(lib.list("b"),[]);
 assert.throws(()=>lib.read("b",a.id),status(404));assert.throws(()=>lib.remove("b",a.id),status(404));
 await assert.rejects(lib.mask("b",a.id,new Uint8Array(8),4,2),status(404));
 lib.remove("a",a.id);assert.deepEqual(lib.list("a"),[]);
});
test("returned metadata and byte buffers cannot mutate stored data",async()=>{
 const lib=new ImmersiveLibrary(),a=await lib.upload("a",await source(),opts);
 const first=lib.read("a",a.id);first.data.fill(0);first.meta.width=999;
 const second=lib.read("a",a.id);assert.equal(second.meta.width,4);assert.notEqual(second.data[0],0);
});
test("expiration and account clear are isolated",async()=>{
 let time=0;const lib=new ImmersiveLibrary({ttlMs:100},()=>time),bytes=await source();
 const a=await lib.upload("a",bytes,opts);time=50;const b=await lib.upload("b",bytes,opts);
 time=101;assert.throws(()=>lib.read("a",a.id),status(404));assert.equal(lib.list("b")[0].id,b.id);
 lib.clear("a");assert.equal(lib.list("b").length,1);lib.clear("b");assert.equal(lib.list("b").length,0);
});
test("account count and global byte quotas do not evict other accounts",async()=>{
 const bytes=await source(),lib=new ImmersiveLibrary({accountCount:1});
 await lib.upload("a",bytes,opts);await assert.rejects(lib.upload("a",bytes,opts),status(429));
 assert.equal((await lib.upload("b",bytes,opts)).width,4);
 const size=lib.list("a")[0].bytes,small=new ImmersiveLibrary({accountBytes:size,totalBytes:size});
 await small.upload("a",bytes,opts);await assert.rejects(small.upload("b",bytes,opts),status(429));
 assert.equal(small.list("a").length,1);
});
test("simultaneous jobs limited and cleared jobs cannot restore deleted assets",async()=>{
 const bytes=await source(),lib=new ImmersiveLibrary({globalJobs:1});
 const running=lib.upload("a",bytes,opts);
 await assert.rejects(lib.upload("b",bytes,opts),status(429));
 lib.clear("a");await assert.rejects(running,status(404));
 assert.deepEqual(lib.list("a"),[]);await lib.upload("b",bytes,opts);
});
test("mask creates a separate transparent result and preserves the original",async()=>{
 const lib=new ImmersiveLibrary(),a=await lib.upload("a",await source(),opts);
 const m=await lib.mask("a",a.id,Uint8Array.from([0,255,255,255,255,255,255,255]),4,2);
 const raw=await sharp(lib.read("a",m.id).data).ensureAlpha().raw().toBuffer();
 assert.equal(raw[3],0);assert.equal(raw[7],255);assert.notEqual(m.id,a.id);assert.equal(lib.list("a").length,2);
 await assert.rejects(lib.mask("a",a.id,new Uint8Array(8),2,4),status(400));
});
test("AVIF output is readable but not editable as input",async()=>{
 const lib=new ImmersiveLibrary(),a=await lib.upload("a",await source(),{...opts,format:"avif"});
 assert.equal(a.format,"avif");await assert.rejects(lib.mask("a",a.id,new Uint8Array(8),4,2),status(400));
});
