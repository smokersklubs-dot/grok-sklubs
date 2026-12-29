import { test } from "node:test";
import assert from "node:assert/strict";
import { initialCompareSlots, resolveVariant, duplicateVariant, variantSvg } from "../src/components/design/designCompareModel.ts";
import { pageSvg } from "../src/components/design/designSvg.ts";
const node={id:"n1",type:"text",name:"Title",x:20,y:10,w:120,h:40,rotation:0,opacity:1,fill:"#000",stroke:"transparent",strokeWidth:0,radius:0,text:"Alpha",fontSize:24};
const page=(id,name,text)=>({id,name,background:"#ffffff",nodes:[{...node,text,id:"n"+id}]});
const doc={v:1,width:800,height:600,pages:[page("p1","First","Alpha"),page("p2","Second","Beta")]};
const prior={...doc,pages:[page("p1","Earlier","Previous")]};
test("compare exactly two default slots, without silently substituting absent page",()=>{
 assert.deepEqual(initialCompareSlots(doc,"p2"),["p2","p1"]);
 assert.deepEqual(initialCompareSlots(prior,"p1"),["p1",""]);
 assert.throws(()=>resolveVariant(doc,"absent"),/design.err.page/);
 assert.equal(resolveVariant(doc,"p2").page.name,"Second");
});
test("comparison uses the original native SVG renderer for the precise selected page",()=>{
 assert.equal(variantSvg(doc,"p2"),pageSvg(doc,1));
 assert.match(variantSvg(doc,"p2"),/Beta/);
 assert.doesNotMatch(variantSvg(doc,"p2"),/Alpha/);
});
test("copy historical page with fresh IDs, all properties and original inputs unchanged",()=>{
 const old=JSON.stringify(doc), earlier=JSON.stringify(prior);
 const r=duplicateVariant(doc,prior,"p1","Earlier copy");
 assert.equal(r.doc.pages.length,3);
 assert.equal(r.doc.pages[2].id,r.id);
 assert.notEqual(r.id,"p1");
 assert.notEqual(r.doc.pages[2].nodes[0].id,prior.pages[0].nodes[0].id);
 assert.equal(r.doc.pages[2].nodes[0].text,"Previous");
 assert.equal(JSON.stringify(doc),old);
 assert.equal(JSON.stringify(prior),earlier);
 assert.equal(r.doc.pages[0],doc.pages[0]);
 assert.notEqual(r.doc.pages[2].nodes[0],prior.pages[0].nodes[0]);
});
test("copy fails on changed dimensions, missing page and document limits",()=>{
 assert.throws(()=>duplicateVariant(doc,{...prior,width:900},"p1","Copy"),/design.err.size/);
 assert.throws(()=>duplicateVariant(doc,prior,"missing","Copy"),/design.err.page/);
 const tooMany={...doc,pages:Array.from({length:40},(_,i)=>page("p"+i,"Page","X"))};
 assert.throws(()=>duplicateVariant(tooMany,prior,"p1","Copy"),/design.err.pages/);
 const nodes={...doc,pages:[{...doc.pages[0],nodes:Array.from({length:400},(_,i)=>({...node,id:"n"+i}))}]};
 assert.throws(()=>duplicateVariant(nodes,prior,"p1","Copy"),/design.err.nodes/);
});
