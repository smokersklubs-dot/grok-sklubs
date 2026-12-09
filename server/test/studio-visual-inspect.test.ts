import assert from "node:assert/strict";
import {test} from "node:test";
import sharp from "sharp";
import {inspectStudioImage,compareStudioImages,MAX_VISUAL_BYTES,combineStudioComposition} from "../src/studio-visual-inspect.js";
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

test("comparison is deterministic, reports color and alpha differences, refuses aspect mismatch",async()=>{
 const make=(color:string,w=64,h=32)=>sharp({create:{width:w,height:h,channels:4,background:color}}).png().toBuffer();
 const red=await make("#ff0000"),blue=await make("#0000ff"),wide=await make("#ff0000",64,16);
 const same=await compareStudioImages(red,red);assert.equal(same.pixelDifference,0);assert.equal(same.alphaDifference,0);
 const diff=await compareStudioImages(red,blue);assert.equal(diff.pixelDifference,.667);assert.equal(diff.alphaDifference,0);
 assert.equal((await compareStudioImages(red,wide)).pixelDifference,null);
 const clear=await make("#00000000");const alpha=await compareStudioImages(red,clear);assert.equal(alpha.pixelDifference,null);assert.equal(alpha.alphaDifference,1);
});

test("transparent image framing measures visible pixels, not guessed subject semantics",async()=>{
 const rgba=Buffer.alloc(100*80*4);
 for(let y=20;y<60;y++)for(let x=10;x<40;x++){const i=(y*100+x)*4;rgba[i]=200;rgba[i+3]=255;}
 const png=await sharp(rgba,{raw:{width:100,height:80,channels:4}}).png().toBuffer();
 const r=await inspectStudioImage(png);
 assert.deepEqual(r.framing?.bounds,{x:.1,y:.25,width:.3,height:.5});
 assert.deepEqual(r.framing?.center,{x:.25,y:.5});
 assert.equal(r.framing?.occupied,.15);
 const opaque=await sharp({create:{width:20,height:20,channels:3,background:"red"}}).png().toBuffer();
 assert.equal((await inspectStudioImage(opaque)).framing,null);
 const empty=await sharp({create:{width:20,height:20,channels:4,background:"#00000000"}}).png().toBuffer();
 assert.equal((await inspectStudioImage(empty)).framing,null);
});

test("composition measures localized opaque edges without inventing a subject",async()=>{
 const flat=await sharp({create:{width:90,height:90,channels:3,background:"black"}}).png().toBuffer();
 assert.equal((await inspectStudioImage(flat)).composition,null);
 const pixels=Buffer.alloc(90*90*3);
 for(let y=8;y<20;y++)for(let x=8;x<20;x++)pixels.fill(255,(y*90+x)*3,(y*90+x+1)*3);
 const png=await sharp(pixels,{raw:{width:90,height:90,channels:3}}).png().toBuffer();
 const r=await inspectStudioImage(png);
 assert.ok(r.composition);
 assert.equal(r.composition.thirds.length,9);
 assert.equal(r.composition.thirds[0],1);
 assert.ok(r.composition.center.x<.25&&r.composition.center.y<.25);
 const clear=await sharp({create:{width:90,height:90,channels:4,background:"#ffffff00"}}).png().toBuffer();
 assert.equal((await inspectStudioImage(clear)).composition,null);
});

test("combined composition uses measured boxes and relative depth without inventing evidence",()=>{
 const composition={center:{x:.25,y:.25},thirds:[1,0,0,0,0,0,0,0,0]};
 const grid=Array.from({length:256},(_,i)=>i<128?.8:.2);
 const objects={detections:[{label:"box",score:.42,box:[0,0,.5,.5]},{label:"small",score:.2,box:[.9,.9,.91,.91]}]};
 const r=combineStudioComposition(composition,objects,{width:16,height:16,grid});
 assert.equal(r.proposals.length,2);
 assert.equal(r.proposals[0].boxRelativeInverseDepth,.8);
 assert.equal(r.proposals[0].depthSamples,64);
 assert.equal(r.proposals[0].detailCenterDistance,0);
 assert.equal(r.proposals[0].touchesBorder,true);
 assert.equal(r.proposals[1].boxRelativeInverseDepth,null);
 assert.equal(combineStudioComposition(null,undefined,undefined).proposals.length,0);
 assert.equal(combineStudioComposition(null,objects,{width:16,height:16,grid:Array(256).fill(NaN)}).proposals[0].boxRelativeInverseDepth,null);
});
