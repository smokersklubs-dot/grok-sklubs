import test from "node:test";
import assert from "node:assert/strict";
import { runtimeFor, preparedChantierId } from "../src/lib/workflowObservation.ts";
const base = {workflowId:"wf_a",revision:2,observedAt:100,chantierId:null,chantierStatus:null,state:"unlinked",nodes:[],transfers:[]};
const linked = {...base,state:"linked",chantierId:"ch_1",chantierStatus:"running",nodes:[{nodeId:"n1",state:"running",attempts:1}],transfers:[{edgeId:"e1",receiptId:"r1",attempt:1,files:1,bytes:22,verifiedAt:99}]};
test("observations stay bound to the exact saved workflow revision",()=>{
 assert.equal(runtimeFor(linked,"wf_a",2),linked);
 assert.equal(runtimeFor(linked,"wf_b",2),null);
 assert.equal(runtimeFor(linked,"wf_a",3),null);
 assert.equal(runtimeFor(base,"wf_a",2),base);
});
test("missing or inconsistent runtime data never becomes progress",()=>{
 for(const bad of [{},null,{...base,nodes:undefined},{...linked,state:"invented"},{...linked,chantierId:null},{...base,nodes:linked.nodes},{...linked,transfers:[{...linked.transfers[0],verifiedAt:101}]},{...linked,nodes:[...linked.nodes,...linked.nodes]}]) assert.equal(runtimeFor(bad,"wf_a",2),null);
});
test("preparing a chantier never grants execution",()=>{
 assert.equal(preparedChantierId({chantierId:"ch_1",executionAuthorized:false}),"ch_1");
 for(const bad of [null,{}, {chantierId:"ch_1",executionAuthorized:true},{chantierId:"ch_1"},{chantierId:" ",executionAuthorized:false}]) assert.equal(preparedChantierId(bad),null);
});
