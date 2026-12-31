import test from 'node:test';
import assert from 'node:assert/strict';
import {cases,score,compare} from './benchmark.mjs';
test('300 unique deterministic fixtures',()=>{const c=cases();assert.equal(c.length,300);assert.equal(new Set(c.map(x=>x.id)).size,300);assert.deepEqual(c,cases());});
test('oracle verifies scorer plumbing only',()=>{const c=cases();const r=score(c,c.map(x=>({id:x.id,output:JSON.stringify(x.expected),latencyMs:1,costUsd:0})));assert.equal(r.passed,300);assert.equal(r.coverage,1);assert.equal(r.passRate,1);assert.equal(r.totalCostUsd,0);});
test('missing answers count against score',()=>{const c=cases();const r=score(c,[]);assert.equal(r.passed,0);assert.equal(r.coverage,0);assert.equal(r.totalCostUsd,null);});
test('invalid answers and reported errors fail',()=>{const c=cases();const r=score(c,[{id:c[0].id,output:'not json'},{id:c[1].id,output:JSON.stringify(c[1].expected),error:'timeout'}]);assert.equal(r.attempted,2);assert.equal(r.passed,0);});
test('duplicate and unknown ids rejected',()=>{const c=cases();assert.throws(()=>score(c,[{id:c[0].id},{id:c[0].id}]));assert.throws(()=>score(c,[{id:'bogus'}]));});
test('partial telemetry stays visibly partial',()=>{const c=cases();const r=score(c,[{id:c[0].id,output:JSON.stringify(c[0].expected),costUsd:0.01},{id:c[1].id,output:JSON.stringify(c[1].expected)}]);assert.equal(r.costKnown,1);assert.equal(r.totalCostUsd,0.01);assert.equal(r.latencyKnown,0);});

test('invalid manifests never produce a green score',()=>{
  const c=cases(); assert.throws(()=>score([],[])); assert.throws(()=>score([c[0],c[0]],[]));
  assert.throws(()=>score([{id:'missing',category:'x'}],[]));
});
test('category names are data, not object prototype keys',()=>{
  const c=[{id:'p',category:'__proto__',expected:1}];
  assert.equal(score(c,[{id:'p',output:'1'}]).categories.__proto__.passed,1);
});
test('paired comparison reports a cost gain only without lost cases',()=>{
  const c=cases().slice(0,5), a=c.map(x=>({id:x.id,output:JSON.stringify(x.expected),costUsd:1,latencyMs:5}));
  const cheaper=a.map(x=>({...x,costUsd:0.5}));
  const r=compare(c,a,cheaper); assert.equal(r.costReduction,0.5);assert.equal(r.candidateMeetsCostTarget,true);
  assert.equal(r.liveEvidenceVerified,false);
  const lost=compare(c,a,cheaper.map((x,i)=>i===0?{...x,output:'null'}:x));
  assert.equal(lost.qualityPreserved,false); assert.deepEqual(lost.lost,[c[0].id]);assert.equal(lost.candidateMeetsCostTarget,false);
});
test('omission or absent cost cannot qualify a candidate',()=>{
  const c=cases().slice(0,2), a=c.map(x=>({id:x.id,output:JSON.stringify(x.expected),costUsd:1}));
  assert.equal(compare(c,a,a.slice(1)).complete,false);
  const r=compare(c,a,a.map(({costUsd,...rest})=>rest));assert.equal(r.costReduction,null);assert.equal(r.candidateMeetsCostTarget,false);
});

test('reports have a version and fingerprint of the exact case manifest',()=>{
 const c=cases().slice(0,3); const r=score(c,[]); assert.equal(r.schemaVersion,1);
 assert.match(r.manifestSha256,/^[a-f0-9]{64}$/);assert.equal(r.liveEvidenceVerified,false);
 assert.equal(score(c,[]).manifestSha256,r.manifestSha256);
 assert.notEqual(score(c.map((x,i)=>i===0?{...x,prompt:x.prompt+' changed'}:x),[]).manifestSha256,r.manifestSha256);
 assert.equal(compare(c,[],[]).manifestSha256,r.manifestSha256);
});
