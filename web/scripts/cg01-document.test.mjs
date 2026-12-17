import test from "node:test";
import assert from "node:assert/strict";
import {createDoc,apply,assertDoc,parseDoc,serializeDoc,history,commit,undo,redo} from "../src/lib/creative-graphics/document.ts";
const L=(id,o={})=>({id,type:"rect",name:id,x:0,y:0,width:100,height:100,rotation:0,opacity:1,visible:true,locked:false,fill:"#1b2f5c",...o});
test("add/update/move/remove keep order and bump revision",()=>{
 let d=createDoc();
 d=apply(d,{op:"add",layer:L("a")});d=apply(d,{op:"add",layer:L("b")});d=apply(d,{op:"add",layer:L("c")});
 d=apply(d,{op:"move",id:"c",to:0});assert.deepEqual(d.layers.map(l=>l.id),["c","a","b"]);
 d=apply(d,{op:"update",id:"a",patch:{x:40,opacity:.5}});assert.equal(d.layers[1].x,40);
 d=apply(d,{op:"remove",id:"b"});assert.equal(d.layers.length,2);assert.equal(d.revision,6);
});
test("immutability",()=>{const d=createDoc();const n=apply(d,{op:"add",layer:L("a")});assert.equal(d.layers.length,0);assert.equal(n.layers.length,1);});
test("optimistic revision conflict",()=>{
 const d=apply(createDoc(),{op:"add",layer:L("a")});
 assert.throws(()=>apply(d,{op:"update",id:"a",patch:{x:1}},0),/conflict/);
 assert.equal(apply(d,{op:"update",id:"a",patch:{x:1}},1).layers[0].x,1);
});
test("rejects invalid and hostile input",()=>{
 const d=createDoc();
 assert.throws(()=>apply(d,{op:"add",layer:L("a",{width:0})}));
 assert.throws(()=>apply(d,{op:"add",layer:L("../x")}));
 assert.throws(()=>apply(d,{op:"add",layer:L("a",{fill:"red;background:url(x)"})}));
 assert.throws(()=>apply(d,{op:"add",layer:L("i",{type:"image",src:"https://evil.test/x.png"})}));
 assert.throws(()=>apply(d,{op:"add",layer:L("i",{type:"image",src:"data:image/svg+xml;base64,PHN2Zz4="})}));
 assert.throws(()=>apply(d,{op:"add",layer:L("t",{type:"text",text:"x",fontSize:0})}));
 assert.throws(()=>apply(d,{op:"update",id:"nope",patch:{}}));
 assert.throws(()=>createDoc(9000,9000));
 assert.throws(()=>apply(apply(d,{op:"add",layer:L("a")}),{op:"add",layer:L("a")}),/Duplicate/);
});
test("accepts embedded raster images and brand tokens",()=>{
 const d=apply(createDoc(),{op:"add",layer:L("i",{type:"image",src:"data:image/png;base64,iVBORw0KGgo="})});
 assert.equal(d.layers[0].type,"image");
 assert.equal(apply(d,{op:"page",background:"var(--bot-blanc-perle)"}).background,"var(--bot-blanc-perle)");
});
test("serialize/parse round trip is faithful; bad schema refused",()=>{
 let d=createDoc(800,600,"#f7f4f0");d=apply(d,{op:"add",layer:L("a",{provenance:{source:"bot"}})});
 assert.deepEqual(parseDoc(serializeDoc(d)),d);
 assert.throws(()=>parseDoc(JSON.stringify({...d,schema:"x"})));
 assert.throws(()=>parseDoc("x".repeat(9e6)));
});
test("undo/redo one step per command",()=>{
 let h=history(createDoc());const d1=apply(h.present,{op:"add",layer:L("a")});h=commit(h,d1);
 const d2=apply(d1,{op:"update",id:"a",patch:{x:9}});h=commit(h,d2);
 h=undo(h);assert.equal(h.present.layers[0].x,0);h=undo(h);assert.equal(h.present.layers.length,0);
 h=redo(h);h=redo(h);assert.equal(h.present.layers[0].x,9);assert.equal(redo(h),h);
});
