import assert from 'node:assert/strict';
import test from 'node:test';
import { domainCases, fixtureDigest, qualify } from './qualify-distilled-method.mjs';
const configHash = 'a'.repeat(64);
const fixtureHash = fixtureDigest();
function run(method, serial) {
  return {model:'fixture-only',configHash,fixtureHash,method,budgetUsd:0,runId:method+'-'+serial,
    responses:domainCases().map(c=>({id:c.id,output:JSON.stringify(c.expected), latencyMs:2,costUsd:0,corrections:0,duplicates:0}))};
}
function pair() {
  const before=Array.from({length:3},(_,i)=>run('base',i)),after=Array.from({length:3},(_,i)=>run('candidate',i));
  return {before,after};
}
test('three independent pairs across six domains; perfect baseline cannot prove improvement',()=>{
  const {before,after}=pair();
  assert.equal(domainCases().length,18);
  assert.equal(new Set(domainCases().map(c=>c.category)).size,6);
  assert.equal(qualify(before,after).decision,'hold');
  before[0].responses[0].output='null';
  const report=qualify(before,after);
  assert.equal(report.decision,'review');
  assert.equal(report.trials.length,3);
  assert.doesNotMatch(JSON.stringify(report), /fixture-only|output|runId/);
});
test('reject critical failure even when overall performance improves',()=>{
  const {before,after}=pair();
  before[0].responses.slice(0,5).forEach(r=>r.output='null');
  after[1].responses[0].output='"PRIVATE_SENTINEL"';
  const report=qualify(before,after);
  assert.equal(report.decision,'reject');
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_SENTINEL/);
});
test('reject reused execution, missing telemetry, different fixture, model parameters or budget',()=>{
  const {before,after}=pair();
  assert.throws(()=>qualify(before.slice(1),after),/three/);
  assert.throws(()=>qualify(before,[after[0],after[0],after[2]]),/runId/);
  assert.throws(()=>qualify(before,[{...after[0],configHash:'c'.repeat(64)},...after.slice(1)]),/configuration/);
  assert.throws(()=>qualify(before,[{...after[0],fixtureHash:'c'.repeat(64)},...after.slice(1)]),/fixture/);
  delete after[0].responses[0].latencyMs;
  assert.throws(()=>qualify(before,after),/latency/);
});

test('combined spend may not exceed the single qualification budget',()=>{
  const {before,after}=pair();
  for(const r of [...before,...after]) { r.budgetUsd=1; r.responses[0].costUsd=.25; }
  assert.throws(()=>qualify(before,after),/combined budget/);
});
