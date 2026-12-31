/** Offline review of one Ollobu T4 run. No model invocation, credentials or runtime changes. */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export const models=['qwen3-4b','qwen3-8b','deepseek-r1-0528-qwen3-8b'];
export const tasks=['arithmetic','json','code','french','classification','reasoning'];
const sequence=['arithmetic-v1','json-v1',...tasks,...tasks];
const positive=x=>Number.isFinite(x)&&x>0;
const pair=(xs,min)=>Array.isArray(xs)&&xs.length===2&&xs.every(x=>positive(x)&&x>min);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function review(report){
  return reviewEvidence(report,false);
}

// Separate entry point. Never reinterpret V5 rows or allow mixed protocols.
export function reviewBounded(report){
  return reviewEvidence(report,true);
}

function reviewEvidence(report,bounded){
  const source=bounded?'489-5daf3e99-lab-transformers-v7':'489-5daf3e99-lab-transformers-v5';
  const protocol=bounded?'bounded-thinking-v7':'direct-final-v5';
  const issues=[], recommendations={}, counts={};
  const result={dispatch:false,fullPass:false,issues,counts,recommendations,
    scope:'lab-review-only',sourceSha256:createHash('sha256').update(JSON.stringify(report)??'').digest('hex')};
  if(report?.dispatch!==false||report.source!==source||
     report.protocol!==protocol||!Number.isSafeInteger(report.pid)||report.pid<1||
     !Array.isArray(report.gpus)||report.gpus.length!==2||!report.gpus.every(g=>g==='Tesla T4')||
     !report.models||Object.keys(report.models).length!==3||
     !models.every(m=>Object.hasOwn(report.models,m))){
    issues.push('unexpected report identity');return result;
  }
  if(bounded&&(report.complete!==true||report.parent_version!==391058909||
      report.bridge_sha!=='00f6a46eb23e8afcb1948c1c6970e29d9e8eb6f2d78910bbc276343ce325c5e2')){
    issues.push('incomplete or unknown bridge');return result;
  }
  const prompts=new Map(), indexes=new Set();
  for(const name of models){
    const run=report.models[name];
    if(!run||run.error||!digest(run.index_sha)||indexes.has(run.index_sha)||
       !Array.isArray(run.rows)||run.rows.length!==sequence.length){
      issues.push(name+' incomplete or ambiguous model');continue;
    }
    indexes.add(run.index_sha);
    let passed=0;
    for(const [i,task] of sequence.entries()){
      const r=run.rows[i];
      if(r?.case!==task||r.worker_error||!digest(r.prompt_sha)||!digest(r.answer_sha)||
         !digest(r.effective_prompt_sha)||!positive(r.ms)||!positive(r.tps)||
         !Number.isSafeInteger(r.tokens)||r.tokens<=0||!pair(r.hits,0)||!pair(r.cuda_ms,0)||
         !pair(r.mib,256)||typeof r.passed!=='boolean'||![200,422,503].includes(r.status)){
        issues.push(name+' invalid evidence '+i);continue;
      }
      if(bounded){
        const deep=name.startsWith('deepseek');
        const numeric=task==='reasoning'||(deep&&task.startsWith('arithmetic'));
        const prefix=deep&&['json','json-v1','code'].includes(task);
        if(!digest(r.raw_final_sha)||r.thinking_enabled!==numeric||r.syntax_prefix!==prefix||
           typeof r.forced_close!=='boolean'||(r.forced_close&&!numeric)||
           typeof r.unwrapped!=='boolean'||r.unwrapped!==(r.answer_sha!==r.raw_final_sha)||
           (r.synthetic_final!==undefined&&(typeof r.synthetic_final!=='string'||
            createHash('sha256').update(r.synthetic_final).digest('hex')!==r.answer_sha)))
          issues.push(name+' invalid decoding evidence '+i);
      }
      if(prompts.has(task)&&prompts.get(task)!==r.prompt_sha)issues.push('prompt mismatch '+task);
      prompts.set(task,r.prompt_sha);
      if(i>=8&&run.rows[i-6]?.effective_prompt_sha!==r.effective_prompt_sha)
        issues.push(name+' inconsistent repeat '+task);
      if(r.passed!==(r.status===200)||r.passed&&(r.finish!=='stop'||r.diagnostic!=='complete'||
          !Number.isSafeInteger(r.answer_chars)||r.answer_chars<=0))issues.push(name+' inconsistent result '+i);
      if(r.passed)passed++;
    }
    counts[name]=passed;
    if(passed!==run.passed)issues.push(name+' inconsistent total');
  }
  if(bounded&&report.full_pass!==models.every(name=>counts[name]===14))
    issues.push('inconsistent full_pass');
  if(issues.length)return result;
  for(const [i,task] of tasks.entries()){
    const candidates=[];
    for(const model of models){
      const rows=report.models[model].rows;
      if(![0,1,i+2,i+8].every(j=>rows[j].passed))continue;
      candidates.push({model,medianMs:(rows[i+2].ms+rows[i+8].ms)/2});
    }
    candidates.sort((a,b)=>a.medianMs-b.medianMs);
    recommendations[task]=candidates.length&&candidates[0].medianMs!==candidates[1]?.medianMs?candidates[0]:null;
  }
  result.fullPass=models.every(name=>counts[name]===14);
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=review(JSON.parse(readFileSync(process.argv[2],'utf8')));
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.issues.length?2:result.fullPass&&Object.values(result.recommendations).every(Boolean)?0:1;
}
