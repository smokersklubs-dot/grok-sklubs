import assert from "node:assert/strict";
import {test} from "node:test";
import sharp from "sharp";
import {trimStudioCutout} from "../src/studio-visual-framing.js";
const signal=()=>new AbortController().signal;
test("trim preserves all nonzero alpha and returns original-relative crop",async()=>{
 const rgba=Buffer.alloc(100*80*4);
 for(let y=20;y<60;y++)for(let x=10;x<40;x++){const i=(y*100+x)*4;rgba[i]=200;rgba[i+3]=255;}
 rgba[(19*100+9)*4+3]=1;
 const png=await sharp(rgba,{raw:{width:100,height:80,channels:4}}).png().toBuffer();
 const r=await trimStudioCutout(png,0,signal());
 assert.deepEqual(r.crop,{left:9,top:19,width:31,height:41});
 assert.deepEqual(r.source,{width:100,height:80});
 const {data,info}=await sharp(r.bytes).raw().toBuffer({resolveWithObject:true});
 assert.equal(info.width,31);assert.equal(info.height,41);assert.equal(data[3],1);
 assert.equal(data[(1*31+1)*4],200);
 const padded=await trimStudioCutout(png,10,signal());
 assert.deepEqual(padded.crop,{left:4,top:14,width:41,height:51});
 assert.deepEqual(await sharp(png).metadata().then(m=>[m.width,m.height]),[100,80]);
});
test("trim rejects empty masks, invalid margins, unsupported input and cancellation",async()=>{
 const empty=await sharp({create:{width:20,height:20,channels:4,background:"#00000000"}}).png().toBuffer();
 await assert.rejects(trimStudioCutout(empty,0,signal()),/no visible/);
 await assert.rejects(trimStudioCutout(empty,21,signal()),/parameters/);
 await assert.rejects(trimStudioCutout(Buffer.from("invalid"),0,signal()));
 const c=new AbortController();c.abort();await assert.rejects(trimStudioCutout(empty,0,c.signal));
});
