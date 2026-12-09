import assert from "node:assert/strict";
import {test} from "node:test";
import sharp from "sharp";
import {inspectStudioImage,MAX_VISUAL_BYTES} from "../src/studio-visual-inspect.js";
test("local image analysis reports dimensions, dominant color, alpha and light",async()=>{
 const png=await sharp({create:{width:320,height:180,channels:4,background:{r:255,g:0,b:0,alpha:1}}}).png().toBuffer();
 const r=await inspectStudioImage(png);
 assert.equal(r.width,320);assert.equal(r.height,180);assert.equal(r.palette[0].color,"#ff0000");assert.equal(r.palette[0].share,1);
 assert.equal(r.transparency,0);assert.equal(r.brightness,.213);assert.equal(r.contrast,0);assert.equal(r.edgeDetail,0);
 const transparent=await sharp({create:{width:16,height:16,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
 const a=await inspectStudioImage(transparent);assert.equal(a.transparency,1);assert.equal(a.brightness,null);assert.deepEqual(a.palette,[]);
});
test("local analysis rejects unsupported formats, oversized and aborted input",async()=>{
 await assert.rejects(inspectStudioImage(Buffer.from("not an image")));
 await assert.rejects(inspectStudioImage(Buffer.alloc(MAX_VISUAL_BYTES+1)));
 const gif=await sharp({create:{width:8,height:8,channels:3,background:"red"}}).gif().toBuffer();
 await assert.rejects(inspectStudioImage(gif));
 const c=new AbortController();c.abort();await assert.rejects(inspectStudioImage(gif,c.signal));
});
test("EXIF orientation is reflected in the report",async()=>{
 const jpg=await sharp({create:{width:20,height:10,channels:3,background:"white"}}).jpeg().withMetadata({orientation:6}).toBuffer();
 const r=await inspectStudioImage(jpg);assert.equal(r.width,10);assert.equal(r.height,20);
});
