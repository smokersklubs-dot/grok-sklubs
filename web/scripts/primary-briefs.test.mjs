import test from "node:test";
import assert from "node:assert/strict";
import {parsePrimaryBriefs} from "../src/lib/primaryBriefs.ts";
test("older servers and gallery mocks do not crash the optional primary briefing",()=>{for(const r of [null,{},[],{cards:null,available:true},{cards:[]},{cards:"bad",available:false}])assert.equal(parsePrimaryBriefs(r),null);});
test("valid cards are retained and invalid counters or rows discarded",()=>{const valid={id:"mission",title:"Research",enabled:true,counts:[{kind:"finding",n:2},{kind:"result",n:1},{kind:"finding",n:5},{kind:"progress",n:1},{kind:"blocker",n:-1}],batchState:"queued",queueStatus:"pending"};assert.deepEqual(parsePrimaryBriefs({available:true,cards:[null,{id:"bad"},valid]}),{available:true,cards:[{...valid,counts:[{kind:"finding",n:2},{kind:"result",n:1}]}]});});

test("receipt and verified source shape parsed defensively",()=>{const c={id:"m",title:"Mission",enabled:true,counts:[],batchState:"queued",queueStatus:"done",loadedAt:100,sources:[{task:"a",bot:"b",seq:2,generation:1},{task:"bad",bot:"b",seq:-1,generation:1}]};assert.deepEqual(parsePrimaryBriefs({available:true,cards:[c]}).cards[0].sources,[c.sources[0]]);assert.equal(parsePrimaryBriefs({available:true,cards:[c]}).cards[0].loadedAt,100);});
