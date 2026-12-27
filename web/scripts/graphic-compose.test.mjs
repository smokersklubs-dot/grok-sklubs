import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, assertDoc, createDoc, getPage, history, commit, undo, redo, parseDoc, serializeDoc } from "../src/lib/creative-graphics/document.ts";
import { composeLayers, expandGroupSelection, groupLayers, ungroupLayers, visualBounds, gradientPoints } from "../src/lib/creative-graphics/compose.ts";

const rect = (id,x,y,width=40,height=20,extra={}) => ({id,type:"rect",name:id,x,y,width,height,rotation:0,opacity:1,visible:true,locked:false,fill:"#123456",...extra});
const add = (layers,w=500,h=400) => layers.reduce((d,l)=>apply(d,{op:"add",layer:l}),createDoc(w,h));
const current = (doc,id,page=0) => getPage(doc,page).layers.find(l=>l.id===id);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const bounds = (doc,id,page=0)=>visualBounds(current(doc,id,page));

test("older documents remain byte-equivalent and bounded optional composition styles round-trip",()=>{
  const legacy=add([rect("a",10,20)]), serialized=serializeDoc(legacy);
  assert.equal(serializeDoc(parseDoc(serialized)),serialized);
  const gradient={angle:45,stops:[{offset:0,color:"#123"},{offset:.5,color:"var(--bot-violet)"},{offset:1,color:"#abcdef80"}]};
  const advanced=apply(legacy,{op:"update",id:"a",patch:{gradient,blendMode:"multiply"}});
  assert.deepEqual(parseDoc(serializeDoc(advanced)),advanced);
  assert.equal(current(advanced,"a").fill,"#123456","solid fallback preserved");
  for(const g of [
    {...gradient,angle:361},{...gradient,angle:NaN},{...gradient,stops:[]},
    {...gradient,stops:[{offset:.1,color:"#000"},{offset:1,color:"#fff"}]},
    {...gradient,stops:[{offset:0,color:"#000"},{offset:0,color:"#fff"},{offset:1,color:"#fff"}]},
    {...gradient,stops:[{offset:0,color:"url(https://example.test/a)"},{offset:1,color:"#fff"}]},
    {...gradient,stops:[{offset:0,color:"#12345"},{offset:1,color:"#fff"}]},
  ]) assert.throws(()=>apply(legacy,{op:"update",id:"a",patch:{gradient:g}}),/gradient/i);
  assert.throws(()=>apply(legacy,{op:"update",id:"a",patch:{blendMode:"unsupported"}}),/blend/i);
  assert.throws(()=>apply(legacy,{op:"update",id:"a",patch:{groupId:"unsafe"}}),/group/i);
  assert.throws(()=>apply(legacy,{op:"add",layer:rect("b",0,0,20,20,{groupId:"unsafe"})}),/group/i);
  assert.throws(()=>assertDoc({...legacy,layers:[{...current(legacy,"a"),groupId:"../outside"}]}),/group/i);
  const text=add([rect("t",0,0,50,20,{type:"text",text:"Title",fontSize:18})]);
  assert.throws(()=>apply(text,{op:"update",id:"t",patch:{gradient}}),/shape/i);
});

test("rotated rectangle and ellipse use page-space bounds, not unrotated width/height",()=>{
  const b=visualBounds(rect("a",100,80,40,20,{rotation:90}));
  near(b.left,80);near(b.top,80);near(b.right,100);near(b.bottom,120);
  const e=visualBounds(rect("e",0,0,100,20,{rotation:45,type:"ellipse"}));
  const projection=Math.sqrt(50*50/2+10*10/2);
  near((e.right-e.left)/2,projection);near((e.bottom-e.top)/2,projection);
  near((e.left+e.right)/2,40/Math.sqrt(2));near((e.top+e.bottom)/2,60/Math.sqrt(2));
});

test("alignment to selection/page preserves transforms, contents, unselected objects and one native revision",()=>{
  const d=add([rect("a",90,40),rect("b",250,130,80,20,{rotation:90}),rect("c",340,42,20,20,{locked:true})]);
  const next=composeLayers(d,0,["a","b"],{kind:"align",axis:"x",edge:"start",relativeTo:"selection"},d.revision);
  near(bounds(next,"a").left,bounds(next,"b").left);
  assert.equal(current(next,"b").rotation,90);
  assert.equal(current(next,"b").y,130);
  assert.equal(current(next,"b").fill,current(d,"b").fill);
  assert.equal(current(next,"c"),current(d,"c"));
  assert.equal(next.revision,d.revision+1);
  assert.equal(composeLayers(next,0,["a","b"],{kind:"align",axis:"x",edge:"start",relativeTo:"selection"}),next);
  const center=composeLayers(next,0,["b"],{kind:"align",axis:"y",edge:"center",relativeTo:"page"});
  near((bounds(center,"b").top+bounds(center,"b").bottom)/2,200);
  const end=composeLayers(center,0,["a"],{kind:"align",axis:"x",edge:"end",relativeTo:"page"});
  near(bounds(end,"a").right,500);
  assert.deepEqual(undo(commit(history(d),next)).present,d);
  assert.deepEqual(redo(undo(commit(history(d),next))).present,next);
  assert.throws(()=>composeLayers(next,0,["a"],{kind:"translate",dx:1,dy:0},d.revision),/conflict/i);
});

test("equal-gap distribution pins endpoints, handles unequal layers, and refuses impossible overlaps",()=>{
  const d=add([rect("a",10,20,40),rect("b",130,70,80,20,{rotation:90}),rect("c",400,190,50)]);
  const next=composeLayers(d,0,["c","a","b"],{kind:"distribute",axis:"x"});
  assert.equal(current(next,"a"),current(d,"a"));assert.equal(current(next,"c"),current(d,"c"));
  near(bounds(next,"b").left-bounds(next,"a").right,bounds(next,"c").left-bounds(next,"b").right);
  const vertical=composeLayers(next,0,["a","b","c"],{kind:"distribute",axis:"y"});
  near(bounds(vertical,"b").top-bounds(vertical,"a").bottom,bounds(vertical,"c").top-bounds(vertical,"b").bottom);
  assert.equal(current(vertical,"b").x,current(next,"b").x);
  const cramped=add([rect("a",0,0,90),rect("b",10,0,90),rect("c",20,0,90)]);
  const before=serializeDoc(cramped);
  assert.throws(()=>composeLayers(cramped,0,["a","b","c"],{kind:"distribute",axis:"x"}),/space/i);
  assert.equal(serializeDoc(cramped),before);
  assert.throws(()=>composeLayers(d,0,["a","b"],{kind:"distribute",axis:"x"}),/three/i);
});

test("flat groups preserve z-order and move/align/distribute as whole units",()=>{
  const d=add([rect("a",10,20,20),rect("unrelated",100,100,20),rect("b",60,40,30),rect("mid",200,80,30),rect("last",400,90,30)]);
  const grouped=groupLayers(d,0,["a","b"],"g1");
  assert.deepEqual(grouped.layers.map(l=>l.id),d.layers.map(l=>l.id));
  assert.equal(grouped.layers[1],d.layers[1]);
  assert.deepEqual(expandGroupSelection(grouped,0,["b"]),["a","b"]);
  assert.equal(groupLayers(grouped,0,["a"],"g1"),grouped);
  assert.throws(()=>groupLayers(grouped,0,["mid","last"],"g1"),/exists/i);
  const moved=composeLayers(grouped,0,["b"],{kind:"translate",dx:12,dy:34});
  assert.equal(current(moved,"a").x,22);assert.equal(current(moved,"b").x,72);
  assert.equal(current(moved,"a").y,54);assert.equal(current(moved,"b").y,74);
  const aligned=composeLayers(moved,0,["a"],{kind:"align",axis:"x",edge:"center",relativeTo:"page"});
  near((bounds(aligned,"a").left+bounds(aligned,"b").right)/2,250);
  near(current(aligned,"b").x-current(aligned,"a").x,50);
  const distributed=composeLayers(grouped,0,["a","mid","last"],{kind:"distribute",axis:"x"});
  near(bounds(distributed,"mid").left-bounds(distributed,"b").right,bounds(distributed,"last").left-bounds(distributed,"mid").right);
  near(current(distributed,"b").x-current(distributed,"a").x,50);
  const noGroup=ungroupLayers(distributed,0,["b"]);
  assert.equal(current(noGroup,"a").groupId,undefined);assert.equal(current(noGroup,"b").groupId,undefined);
  near(current(noGroup,"a").x,current(distributed,"a").x);
  assert.equal(ungroupLayers(noGroup,0,["a"]),noGroup);
});

test("groups are page-local, hidden/locked/unknown/duplicate selections fail atomically",()=>{
  let d=groupLayers(add([rect("a",10,20),rect("b",80,20),rect("outside",200,20)]),0,["a","b"],"g1");
  d=apply(d,{op:"addPage",copyOf:0,id:"next"});
  const moved=composeLayers(d,1,["a"],{kind:"translate",dx:60,dy:0});
  assert.equal(current(moved,"a",0).x,current(d,"a",0).x);
  assert.equal(current(moved,"a",1).x,current(d,"a",1).x+60);
  assert.equal(current(moved,"b",1).x,current(d,"b",1).x+60);
  for(const patch of [{locked:true},{visible:false}]){
    const blocked=apply(d,{op:"update",page:1,id:"b",patch});
    const before=serializeDoc(blocked);
    assert.throws(()=>composeLayers(blocked,1,["a"],{kind:"translate",dx:1,dy:0}),/locked or hidden/i);
    assert.throws(()=>ungroupLayers(blocked,1,["a"]),/locked or hidden/i);
    assert.equal(serializeDoc(blocked),before);
  }
  for(const ids of [[],["a","a"],["absent"]])assert.throws(()=>composeLayers(d,0,ids,{kind:"translate",dx:1,dy:0}));
  assert.throws(()=>composeLayers(d,2,["a"],{kind:"translate",dx:1,dy:0}),/page/i);
  assert.throws(()=>composeLayers(d,0,["a"],{kind:"translate",dx:1e6,dy:0}),/bounds/i);
  assert.equal(composeLayers(d,0,["a"],{kind:"translate",dx:0,dy:0}),d);
});

test("native linear gradient points cover the authored shape and resolve palette stops without altering data",()=>{
  const g={angle:0,stops:[{offset:0,color:"var(--bot-violet)"},{offset:1,color:"#fff"}]};
  const horizontal=gradientPoints(rect("a",0,0,100,40),g,v=>v.startsWith("var")?"#9944aa":v);
  assert.deepEqual(horizontal,{start:{x:0,y:20},end:{x:100,y:20},colorStops:[0,"#9944aa",1,"#fff"]});
  const vertical=gradientPoints(rect("b",10,10,100,40),{...g,angle:90});
  assert.deepEqual(vertical.start,{x:50,y:0});assert.deepEqual(vertical.end,{x:50,y:40});
  const ellipse=gradientPoints(rect("e",0,0,100,40,{type:"ellipse"}),g);
  assert.deepEqual(ellipse.start,{x:-50,y:0});assert.deepEqual(ellipse.end,{x:50,y:0});
  assert.equal(g.stops[0].color,"var(--bot-violet)");
  assert.throws(()=>gradientPoints(rect("t",0,0,100,40,{type:"text"}),g),/shape/i);
});
