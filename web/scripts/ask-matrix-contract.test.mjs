import test from "node:test";
import assert from "node:assert/strict";
import { isAskMatrix, isAskMode, isAskLeads } from "../src/lib/askMatrix.ts";
const base = {mode:"open",bots:[{id:"a",name:"A"},{id:"b",name:"B"}],cells:{a:{b:{ok:true,via:null}},b:{a:{ok:false,via:"a"}}},maxHelpers:2,queued:0};
test("an explicit decision is required for every distinct agent pair",()=>{
 assert.equal(isAskMatrix(base),true);
 assert.equal(isAskMatrix({ ...base,cells:{a:{b:{ok:true,via:null}}}}),false);
 assert.equal(isAskMatrix({}),false);
 assert.equal(isAskMatrix({...base,bots:undefined}),false);
 assert.equal(isAskMatrix({...base,bots:[],cells:{}}),true);
});
test("the settings panel answers fail closed on malformed data",()=>{
 assert.equal(isAskMode("open"),true);
 assert.equal(isAskMode("hierarchy"),true);
 assert.equal(isAskMode("everything"),false);
 assert.equal(isAskMode(undefined),false);
 assert.equal(isAskLeads({s1:"b1",s2:null}),true);
 assert.equal(isAskLeads({}),true);
 assert.equal(isAskLeads({s1:42}),false);
 assert.equal(isAskLeads(null),false);
 assert.equal(isAskLeads([["s1","b1"]]),false);
});
