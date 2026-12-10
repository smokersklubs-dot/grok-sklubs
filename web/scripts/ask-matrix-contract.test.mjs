import test from "node:test";
import assert from "node:assert/strict";
import { isAskMatrix } from "../src/lib/askMatrix.ts";
const base = {mode:"open",bots:[{id:"a",name:"A"},{id:"b",name:"B"}],cells:{a:{b:{ok:true,via:null}},b:{a:{ok:false,via:"a"}}},maxHelpers:2,queued:0};
test("an explicit decision is required for every distinct agent pair",()=>{
 assert.equal(isAskMatrix(base),true);
 assert.equal(isAskMatrix({ ...base,cells:{a:{b:{ok:true,via:null}}}}),false);
 assert.equal(isAskMatrix({}),false);
 assert.equal(isAskMatrix({...base,bots:undefined}),false);
 assert.equal(isAskMatrix({...base,bots:[],cells:{}}),true);
});
