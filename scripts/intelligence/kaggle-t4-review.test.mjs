import test from 'node:test';
import assert from 'node:assert/strict';
import {models,tasks,review} from './kaggle-t4-review.mjs';
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
function fixture(){
  const report={pid:44,gpus:['Tesla T4','Tesla T4'],dispatch:false,source:'489-5daf3e99-lab-transformers-v5',protocol:'direct-final-v5',models:{}};
  for(const [i,name] of models.entries()){
    const rows=['arithmetic-v1','json-v1',...tasks,...tasks].map(task=>({
      case:task,prompt_sha:hash(task),effective_prompt_sha:hash(name+task),answer_sha:hash('ok'),
      cuda_ms:[1,2],hits:[1,1],mib:[3000,3500],ms:200+i,tokens:2,tps:10,
      finish:'stop',status:200,passed:true,diagnostic:'complete',answer_chars:2}));
    report.models[name]={index_sha:hash(name),rows,passed:14};
  }
  return report;
}
test('fastest eligible per task, never dispatch',()=>{
  const r=review(fixture());assert.equal(r.fullPass,true);assert.equal(r.dispatch,false);
  for(const t of tasks)assert.equal(r.recommendations[t].model,models[0]);
});
test('failed repeat excludes only that task, full pass stays false',()=>{
  const x=fixture(),m=x.models[models[0]];m.passed--;Object.assign(m.rows[13],{passed:false,status:422});
  const r=review(x);assert.equal(r.fullPass,false);assert.equal(r.recommendations.reasoning.model,models[1]);
  assert.equal(r.recommendations.json.model,models[0]);
});
test('failed warmup excludes model, ties abstain',()=>{
  const x=fixture(),m=x.models[models[0]];m.passed--;Object.assign(m.rows[1],{passed:false,status:503});
  x.models[models[2]].rows[2].ms=200;
  const r=review(x);assert.equal(r.recommendations.arithmetic,null);assert.equal(r.recommendations.code.model,models[1]);
});
for(const [label,change] of Object.entries({
  incomplete:m=>m.rows.pop(),wrongGPU:m=>m.rows[5].hits[1]=0,
  wrongPrompt:m=>m.rows[8].prompt_sha=hash('other'),truncated:m=>m.rows[2].finish='length',
  invalidTiming:m=>m.rows[9].ms=NaN,wrongTotal:m=>m.passed=13,
  broken:m=>m.rows[3]=null
}))test(label+' blocks selection',()=>{
  const x=fixture();change(x.models[models[2]]);const r=review(x);
  assert.ok(r.issues.length);assert.deepEqual(r.recommendations,{});assert.equal(r.fullPass,false);
});
