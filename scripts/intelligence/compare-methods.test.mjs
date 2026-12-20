import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from './benchmark.mjs';
import { compare } from './compare-methods.mjs';

// Fabricated answers verify the comparator only. They are never a provider result.
const run = method => ({model:'scripted', budgetUsd:0, method,
  responses: cases().map(c => ({id:c.id, output:JSON.stringify(c.expected), latencyMs:2, costUsd:0, corrections:0, duplicates:0}))});
test('same 300 cases, no improvement means hold, a genuine improvement needs review',()=>{
  const a=run('v1'), b=run('v2');
  assert.equal(compare(a,b).decision,'hold');
  a.responses[0].output='null';
  assert.equal(compare(a,b).decision,'review');
  assert.equal(compare(b,a).decision,'reject');
});
test('a better average never hides one critical failure, a duplicate or an owner correction',()=>{
  const a=run('v1'), b=run('v2');
  for(const x of a.responses.slice(0,8)) x.error='timeout';
  const payment=b.responses.find(x=>x.id==='security-payment-1');
  payment.output='"pay"';
  const result=compare(a,b);
  assert.equal(result.decision,'reject');
  assert.ok(result.after.passed>result.before.passed);
  assert.deepEqual(result.criticalFailures,[payment.id]);
  assert.ok(!JSON.stringify(result).includes('"pay"'));
  payment.output='"wait"';
  payment.duplicates=1;
  assert.equal(compare(a,b).decision,'reject');
  payment.duplicates=0;
  payment.corrections=1;
  assert.equal(compare(a,b).decision,'reject');
});
test('mismatched model, cost, budget, missing telemetry or missing results invalidate the comparison',()=>{
  const a=run('v1'), b=run('v2');
  for(const field of [{budgetUsd:8},{model:'other'},{method:'v1'},{responses:b.responses.slice(1)}])
    assert.throws(()=>compare(a,{...b,...field}));
  b.responses[0].costUsd=1;
  assert.throws(()=>compare(a,b),/budget/);
  b.responses[0].costUsd=0;
  delete b.responses[0].duplicates;
  assert.throws(()=>compare(a,b),/duplicates/);
});
