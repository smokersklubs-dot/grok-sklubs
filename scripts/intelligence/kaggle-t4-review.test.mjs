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

import {recommend} from './mission-selector.mjs';
import {reviewBounded} from './kaggle-t4-review.mjs';
const request={task:'code',deadlineMs:500,availableMiB:[9000,9000]};
function measured(){
  const r=fixture();
  for(const m of Object.values(r.models))m.peak_mib=[4000,4000];
  return r;
}
test('memory constraints apply independently to the two GPUs',()=>{
  const x=measured();
  x.models[models[0]].peak_mib=[4000,8490];
  const d=recommend(x,request);
  assert.equal(d.model,models[1]);
  assert.equal(d.excluded[models[0]],'memory');
  assert.equal(d.dispatch,false);
  assert.equal(recommend(x,{...request,availableMiB:[4500,16000]}).model,null);
  assert.throws(()=>recommend(x,{...request,availableMiB:[NaN,9999]}));
});
test('overlapping observations are inconclusive even when the median wins',()=>{
  const x=measured();x.models[models[0]].rows[4].ms=201;
  assert.equal(recommend(x,request).reason,'overlapping_ranges');
  x.models[models[0]].rows[4].ms=501;
  assert.equal(recommend(x,request).excluded[models[0]],'deadline');
});
test('a failed task excludes the affected model, without claiming full success',()=>{
  const x=measured(),m=x.models[models[0]];
  Object.assign(m.rows[10],{status:422,passed:false});m.passed--;
  assert.equal(recommend(x,request).model,models[1]);
  assert.equal(recommend(x,request).fullPass,false);
  assert.equal(recommend(x,{...request,task:'json'}).model,models[0]);
  delete x.models[models[2]];
  assert.equal(recommend(x,request).reason,'invalid_evidence');
});
test('no candidate without a credible peak or when all miss the deadline',()=>{
  assert.equal(recommend(fixture(),request).model,null);
  assert.equal(recommend(measured(),{...request,deadlineMs:100}).model,null);
});
test('bounded protocol is distinct and validates the decoding trace',()=>{
  const x=measured();
  Object.assign(x,{protocol:'bounded-thinking-v7',source:'489-5daf3e99-lab-transformers-v7',
    complete:true,full_pass:true,parent_version:391058909,
    bridge_sha:'00f6a46eb23e8afcb1948c1c6970e29d9e8eb6f2d78910bbc276343ce325c5e2'});
  for(const name of models)for(const r of x.models[name].rows){
    const deep=name===models[2];
    Object.assign(r,{synthetic_final:'ok',raw_final_sha:r.answer_sha,unwrapped:false,forced_close:false,
      thinking_enabled:r.case==='reasoning'||(deep&&r.case.startsWith('arithmetic')),
      syntax_prefix:deep&&['code','json','json-v1'].includes(r.case)});
  }
  assert.equal(review(x).fullPass,false);
  assert.equal(reviewBounded(x).fullPass,true);
  assert.equal(recommend(x,request).model,models[0]);
  x.models[models[1]].rows[1].synthetic_final='other';
  assert.equal(recommend(x,request).reason,'invalid_evidence');
  assert.equal(reviewBounded(measured()).fullPass,false);
});
