import test from 'node:test';
import assert from 'node:assert/strict';
import {cases,score} from './benchmark.mjs';
test('300 unique deterministic fixtures',()=>{const c=cases();assert.equal(c.length,300);assert.equal(new Set(c.map(x=>x.id)).size,300);assert.deepEqual(c,cases());});
test('oracle verifies scorer plumbing only',()=>{const c=cases();const r=score(c,c.map(x=>({id:x.id,output:JSON.stringify(x.expected),latencyMs:1,costUsd:0})));assert.equal(r.passed,300);assert.equal(r.coverage,1);assert.equal(r.passRate,1);assert.equal(r.totalCostUsd,0);});
test('missing answers count against score',()=>{const c=cases();const r=score(c,[]);assert.equal(r.passed,0);assert.equal(r.coverage,0);assert.equal(r.totalCostUsd,null);});
test('invalid answers and reported errors fail',()=>{const c=cases();const r=score(c,[{id:c[0].id,output:'not json'},{id:c[1].id,output:JSON.stringify(c[1].expected),error:'timeout'}]);assert.equal(r.attempted,2);assert.equal(r.passed,0);});
test('duplicate and unknown ids rejected',()=>{const c=cases();assert.throws(()=>score(c,[{id:c[0].id},{id:c[0].id}]));assert.throws(()=>score(c,[{id:'bogus'}]));});
test('partial telemetry stays visibly partial',()=>{const c=cases();const r=score(c,[{id:c[0].id,output:JSON.stringify(c[0].expected),costUsd:0.01},{id:c[1].id,output:JSON.stringify(c[1].expected)}]);assert.equal(r.costKnown,1);assert.equal(r.totalCostUsd,0.01);assert.equal(r.latencyKnown,0);});
