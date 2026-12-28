import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { annotationRectangle, annotationDimensions, annotationRequest, annotationSource } from '../src/lib/creative-graphics/annotation.ts';
const src='data:image/png;base64,AAECAw==', mask='data:image/png;base64,AQIDBA==';
test('drag rectangle uses bounded integer source pixels, including reverse and outside drag',()=>{
 assert.deepEqual(annotationRectangle({x:1.2,y:.8},{x:.25,y:-.5},{width:400,height:200}),{x:100,y:0,width:300,height:160});
 assert.equal(annotationRectangle({x:.5,y:.5},{x:.5,y:.5},{width:400,height:200}),null);
 assert.equal(annotationRectangle({x:NaN,y:0},{x:1,y:1},{width:400,height:200}),null);
});
test('source and image dimensions are explicitly bounded and local',()=>{
 assert.equal(annotationSource(src),true);assert.equal(annotationSource('https://example.test/a.png'),false);
 assert.equal(annotationSource('data:image/svg+xml;base64,AA=='),false);
 assert.equal(annotationDimensions({width:4096,height:4096}),false);
 assert.equal(annotationDimensions({width:3840,height:2160}),true);
 assert.equal(annotationDimensions({width:1,height:0}),false);
});
test('edit request contains unchanged source, precise mask semantics, hash and no authorization',async()=>{
 const selection=Object.freeze({x:10,y:2,width:5,height:7});
 const r=await annotationRequest(src,mask,{width:20,height:10},selection,'  Change blue to red  ');
 assert.equal(r.source.dataUrl,src); assert.equal(r.source.sha256,'054edec1d0211f624fed0cbca9d4f9400b0e491c43742af2c5b0abebf0c990d8');
 assert.deepEqual(r.selection,selection);assert.equal(r.mask.dataUrl,mask);assert.equal(r.mask.transparentArea,'editable');
 assert.equal(r.status,'prepared-not-executed');assert.equal(r.instruction,'Change blue to red');assert.equal(r.source.width,20);
 assert.equal(Object.hasOwn(r,'confirm'),false);assert.equal(Object.hasOwn(r,'botId'),false);
 await assert.rejects(()=>annotationRequest(src,mask,{width:20,height:10},{x:19,y:0,width:2,height:1},'edit'));
 await assert.rejects(()=>annotationRequest(src,mask,{width:20,height:10},selection,'   '));
});
test('native Design Studio mounts the annotation on its selected image layer only',()=>{
 const ui=readFileSync(new URL('../src/components/DesignStudio.tsx',import.meta.url),'utf8');
 assert.match(ui,/DesignImageAnnotation/); assert.match(ui,/cur\.type === "image"[^]*?<DesignImageAnnotation[^]*?src=\{cur\.src\}/);
 const panel=readFileSync(new URL('../src/components/DesignImageAnnotation.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(panel,/\bfetch\(|\bnativeApi\(|\baiGenerate\(/);
});
