
import assert from "node:assert/strict";
import { test } from "node:test";
import { importLayerManifest } from "../src/lib/creative-graphics/layer-manifest.ts";
const m={schema:"ollobu.canvix.layers.v1",width:240,height:240,layers:[{id:"heading",type:"text",name:"Heading",x:0,y:0,width:200,height:100,text:"Headline",fontSize:35,typography:{align:"center",weight:"bold",letterSpacing:2,lineHeight:1.2}}]};
test("text manifest preserves editable typography and requires no image decode",async()=>{let calls=0;const r=await importLayerManifest(JSON.stringify(m),async()=>{calls++;throw Error("unexpected decode")});assert.equal(calls,0);assert.deepEqual(r.doc.layers[0].typography,m.layers[0].typography);assert.equal(r.doc.layers[0].text,"Headline");assert.equal(r.doc.layers[0].provenance.source,"import");});
test("invalid typography in an untrusted manifest fails validation before decode",async()=>{let calls=0;const bad={...m,layers:[{...m.layers[0],typography:{align:"url(https://example.test)"}}]};await assert.rejects(importLayerManifest(JSON.stringify(bad),async()=>{calls++;throw Error("unexpected decode")}),/Invalid text typography/);assert.equal(calls,0);});
test("image manifest cannot carry text typography",async()=>{let calls=0;const bad={...m,layers:[{id:"img",type:"image",name:"I",x:0,y:0,width:20,height:20,src:"bad",typography:{weight:"bold"}}]};await assert.rejects(importLayerManifest(JSON.stringify(bad),async()=>{calls++;throw Error("unexpected decode")}),/Unexpected image fields/);assert.equal(calls,0);});
