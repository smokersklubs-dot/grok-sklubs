import test from "node:test";
import assert from "node:assert/strict";
import {snapGraphic} from "../src/lib/creative-graphics/snap.ts";
const page={width:100,height:100};
const box=(x,y,width=10,height=10)=>({x,y,width,height});
test("snap to page edges and centers",()=>{
 assert.deepEqual(snapGraphic(box(2,43),[],page),{dx:-2,dy:2,guides:[{axis:"x",position:0},{axis:"y",position:50}]});
});
test("nearest peer edge and no mutation",()=>{
 const moving=Object.freeze(box(21,24)),peer=Object.freeze(box(34,30));
 const result=snapGraphic(moving,[peer],page);
 assert.equal(result.dx,3);assert.equal(result.dy,1);
 assert.equal(moving.x,21);assert.equal(peer.y,30);
});
test("beyond threshold and disabled",()=>{
 assert.deepEqual(snapGraphic(box(20,20),[],page),{dx:0,dy:0,guides:[]});
 assert.deepEqual(snapGraphic(box(2,43),[],page,false),{dx:0,dy:0,guides:[]});
});
test("invalid or unbounded geometry is refused",()=>{
 assert.throws(()=>snapGraphic(box(NaN,0),[],page));
 assert.throws(()=>snapGraphic(box(0,0,-1),[],page));
 assert.throws(()=>snapGraphic(box(0,0),[],{width:0,height:100}));
 assert.throws(()=>snapGraphic(box(0,0),Array.from({length:2001},()=>box(1,1)),page));
});
