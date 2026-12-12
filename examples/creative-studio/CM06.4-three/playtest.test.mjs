import test from 'node:test';import assert from 'node:assert/strict';import {scenarios,campaign,playtest} from './playtest.mjs';import {demoRows} from './rules.mjs';
test('reference and six generated scenarios complete physically and replay',{timeout:120000},async()=>{const r=await campaign(scenarios(6,42));assert.equal(r.complete,true,JSON.stringify(r.results.map(({evidence,...s})=>s)));assert.equal(r.passed,7);});
test('bounded failure retains diagnostic trace',async()=>{const r=await playtest(demoRows,{maxTicks:1});assert.equal(r.status,'failed');assert.equal(r.reason,'tick-budget');assert.equal(r.trace.frames.length,1);});
test('invalid scenario count is rejected',()=>assert.throws(()=>scenarios(33)));
