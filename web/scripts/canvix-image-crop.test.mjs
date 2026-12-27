import { addTextLayer, createDoc, setImageCrop, parseDoc, serializeDoc } from "../src/lib/creative-graphics/editor.ts";
import assert from "node:assert/strict"; import {test} from "node:test";
const d0=addTextLayer(createDoc(800,600),"Titre",{x:20,y:10});
const crop={left:10,top:15,right:10,bottom:15};
test("crop retains original canvas and all text coordinates",()=>{const d=setImageCrop(d0,crop);assert.deepEqual(d.layers,d0.layers);assert.deepEqual([d.width,d.height],[800,600]);assert.equal(d0.crop,undefined);assert.deepEqual(parseDoc(serializeDoc(d)).crop,crop);});
test("reset crop restores original document geometry, invalid crop rejected",()=>{const d=setImageCrop(d0,crop);const reset=setImageCrop(d,{left:0,top:0,right:0,bottom:0});assert.deepEqual(reset.layers,d.layers);assert.equal(reset.crop,undefined);assert.throws(()=>setImageCrop(d,{...crop,left:90}));});
test("old JSON remains byte-stable",()=>assert.equal(serializeDoc(parseDoc(serializeDoc(d0))),serializeDoc(d0)));

import { serializeProject, parseProject } from "../src/lib/creative-graphics/project.ts";
test("Canvix version sidecar stores crop while retaining exact source reference",()=>{
 const source={path:"uploads/crop-source.png",digest:"a".repeat(64),bytes:64};const preview={path:"uploads/crop-canvix.png",digest:"b".repeat(64),bytes:32};
 const d=setImageCrop(d0,crop), json=serializeProject(d,source,preview), project=parseProject(json);
 assert.deepEqual(project.source,source);assert.deepEqual(project.preview,preview);assert.deepEqual(project.document,d);
 assert.equal(serializeProject(project.document,source,preview),json);
});
