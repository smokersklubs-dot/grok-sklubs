import { apply, createDoc, parseDoc, serializeDoc, commit, history, undo, redo, cropPixels, getPage } from "../src/lib/creative-graphics/document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
const src = "data:image/png;base64,AAAA";
const layer = {id:"photo",type:"image",name:"Photo",x:100,y:50,width:400,height:200,rotation:0,opacity:1,visible:true,locked:false,src};
const photo = () => apply(createDoc(800,600), {op:"add",layer});
const crop = {left:25,top:10,right:25,bottom:10};
test("crop changes only frame and visible portion, retaining original bytes", () => {
  const d=photo(), n=apply(d,{op:"cropImage",id:"photo",crop}), l=n.layers[0];
  assert.deepEqual([l.x,l.y,l.width,l.height], [200,70,200,160]);
  assert.equal(l.src,src); assert.equal(d.layers[0].crop,undefined); assert.deepEqual(l.crop,crop);
  assert.deepEqual(parseDoc(serializeDoc(n)).layers[0],l);
});
test("reset restores original size and position, one undo step", () => {
 const d=photo(), n=apply(d,{op:"cropImage",id:"photo",crop});
 const restored=apply(n,{op:"cropImage",id:"photo",crop:{left:0,top:0,right:0,bottom:0}});
 assert.deepEqual([restored.layers[0].x,restored.layers[0].y,restored.layers[0].width,restored.layers[0].height],[100,50,400,200]);
 const hist=commit(history(d),n); assert.deepEqual(undo(hist).present,d); assert.deepEqual(redo(undo(hist)).present,n);
});
test("crop preserves rotation; placement offset follows the layer angle",()=>{
 const d=apply(photo(),{op:"update",id:"photo",patch:{rotation:90}}), n=apply(d,{op:"cropImage",id:"photo",crop});
 assert.deepEqual([n.layers[0].x,n.layers[0].y,n.layers[0].rotation], [80,150,90]);
});
test("crop is rejected for a locked or non-image layer",()=>{
 const d=apply(photo(),{op:"update",id:"photo",patch:{locked:true}});
 assert.throws(()=>apply(d,{op:"cropImage",id:"photo",crop}),/locked/i);
 const other=apply(createDoc(),{op:"add",layer:{...layer,type:"rect",src:undefined}});
 assert.throws(()=>apply(other,{op:"cropImage",id:"photo",crop}),/image/i);
});
test("crop schema rejects empty, negative, fractional or over-cropped margins",()=>{
 for(const bad of [{...crop,left:-1},{...crop,left:0.1},{...crop,left:75},{...crop,bottom:90},{}]){
   assert.throws(()=>apply(photo(),{op:"cropImage",id:"photo",crop:bad}),/crop/i);
 }
});
test("cropping never bypasses validation through a general patch",()=>{
 assert.throws(()=>apply(photo(),{op:"update",id:"photo",patch:{crop}}),/crop/i);
});
test("pixel rect is based on the original image, not the scaled frame",()=>{
 assert.deepEqual(cropPixels(crop,4000,2000),{x:1000,y:200,width:2000,height:1600});
 assert.deepEqual(cropPixels(undefined,20,10),{x:0,y:0,width:20,height:10});
});
test("crop on page two does not affect the first page or its source",()=>{
 const d=apply(photo(),{op:"addPage",copyOf:0});
 const n=apply(d,{op:"cropImage",id:"photo",crop,page:1});
 assert.equal(n.layers[0].crop,undefined);assert.deepEqual(getPage(n,1).layers[0].crop,crop);
 assert.equal(getPage(n,1).layers[0].src,src);
});
