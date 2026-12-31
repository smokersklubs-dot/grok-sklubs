/** OL-01. Offline admission per task, for a single dual T4 observation.
 * Two repetitions describe a range, not a population p95.
 * No dispatch, registry changes, weight downloads or runtime policy changes.
 */
import {models,tasks,review,reviewBounded} from './kaggle-t4-review.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function recommend(report,{task,deadlineMs,availableMiB,reserveMiB=512}={}){
  if(!tasks.includes(task)||!Number.isFinite(deadlineMs)||deadlineMs<=0||
     !Number.isSafeInteger(reserveMiB)||reserveMiB<0||
     !Array.isArray(availableMiB)||availableMiB.length!==2||
     ![0,1].every(i=>Number.isSafeInteger(availableMiB[i])&&availableMiB[i]>0))
    throw new RangeError('Task, deadline and free memory per device are required');
  const evidence=report?.protocol==='bounded-thinking-v7'?reviewBounded(report):review(report);
  const excluded={},eligible=[];
  const base={dispatch:false,scope:'lab-only',task,sourceSha256:evidence.sourceSha256,
    model:null,fullPass:evidence.fullPass,excluded,eligible};
  if(evidence.issues.length)return {...base,reason:'invalid_evidence',issues:evidence.issues};
  const i=tasks.indexOf(task);
  for(const name of models){
    const {rows,peak_mib:peak}=report.models[name];
    const pair=[rows[i+2],rows[i+8]];
    const repeats=[rows[0],rows[1],...pair];
    if(!repeats.every(r=>r.passed)){excluded[name]='failed_warmup_or_task';continue;}
    if(!Array.isArray(peak)||peak.length!==2||![0,1].every(d=>
      Number.isSafeInteger(peak[d])&&rows.every(r=>Number.isSafeInteger(r.mib[d])&&r.mib[d]<=peak[d]))){
      excluded[name]='unverified_peak';continue;
    }
    if(peak.some((value,d)=>value+reserveMiB>availableMiB[d])){
      excluded[name]='memory';continue;
    }
    const [bestMs,worstMs]=pair.map(r=>r.ms).sort((a,b)=>a-b);
    if(worstMs>deadlineMs){excluded[name]='deadline';continue;}
    eligible.push({name,bestMs,worstMs,medianMs:(bestMs+worstMs)/2,peakMiB:[...peak]});
  }
  eligible.sort((a,b)=>a.worstMs-b.worstMs||a.medianMs-b.medianMs);
  if(!eligible.length)return {...base,reason:'no_eligible_model'};
  // Require a strictly separated range to claim a winner. Never break ties by list order.
  if(eligible.slice(1).some(other=>other.bestMs<=eligible[0].worstMs))
    return {...base,reason:'overlapping_ranges'};
  return {...base,model:eligible[0].name,reason:'eligible'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,ms,gpu0,gpu1]=process.argv.slice(2);
  const report=JSON.parse(readFileSync(file,'utf8'));
  const decisions=tasks.map(task=>recommend(report,{task,deadlineMs:Number(ms),availableMiB:[Number(gpu0),Number(gpu1)]}));
  console.log(JSON.stringify(decisions,null,2));
  process.exitCode=decisions.every(x=>x.model&&x.fullPass)?0:1;
}
