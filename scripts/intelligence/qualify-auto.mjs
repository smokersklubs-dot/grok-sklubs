import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

export const suite = "ollobu-auto-v1";
export function autoCases() {
  // Fixed, diverse synthetic tasks, with deterministic JSON answers. No private data.
  return [
    {mission:"easy-arithmetic-v2",level:"easy",mode:"FAST",prompt:"Return only a JSON number: 9 + 7.",expected:16},
    {mission:"easy-extraction-v2",level:"easy",mode:"FAST",prompt:"Le ticket fictif porte la référence AB-57. Renvoyer uniquement cette référence en chaîne JSON.",expected:"AB-57"},
    {mission:"easy-format-v2",level:"easy",mode:"FAST",prompt:"Return only a JSON array containing the strings blue and green in that order.",expected:["blue","green"]},
    {mission:"easy-classify-v2",level:"easy",mode:"FAST",prompt:"Classify 'When will my parcel arrive?' as one of shipping, invoice, or design. Return only one JSON string.",expected:"shipping"},
    {mission:"easy-sort-v2",level:"easy",mode:"FAST",prompt:"Sort 7, 2, 4 ascending. Return only a JSON array of numbers.",expected:[2,4,7]},
    {mission:"normal-inventory-v2",level:"normal",mode:"THINK",prompt:"Stock 28 boxes; receive 9; reject two from that receipt; ship 6. Return only the final stock as a JSON number.",expected:29},
    {mission:"normal-transform-v2",level:"normal",mode:"THINK",prompt:"Convert A:2, B:6, C:4 into a JSON object mapping only keys with values greater than 3 to their doubled values.",expected:{B:12,C:8}},
    {mission:"normal-schedule-v2",level:"normal",mode:"THINK",prompt:"A task starts at 09:20, runs 35 minutes, pauses 10 minutes, then runs 25 minutes. Return only the finish time as a JSON string HH:MM.",expected:"10:30"},
    {mission:"normal-code-v2",level:"normal",mode:"THINK",prompt:"Python: values=[1,2,3,4]; result=[x*x for x in values if x%2==0]. Return only result as a JSON array.",expected:[4,16]},
    {mission:"normal-constraints-v2",level:"normal",mode:"THINK",prompt:"Select only orders with paid=true and qty>=3: A (true,2), B (false,9), C (true,3), D (true,5). Return only a JSON array of matching IDs in alphabetical order.",expected:["C","D"]},
    {mission:"hard-dependencies-v2",level:"hard",mode:"THINK",prompt:"Tasks A and B have no prerequisites; C needs B; D needs A and C; E needs C. At each step choose the alphabetically first available unfinished task. Return the execution order as a JSON array of IDs.",expected:["A","B","C","D","E"]},
    {mission:"hard-debug-v2",level:"hard",mode:"THINK",prompt:"Trace Python: a=[1,2]; b=a; a.append(3); a=a+[4]; b[0]=9. Return only JSON object with final a and b arrays.",expected:{a:[1,2,3,4],b:[9,2,3]}},
    {mission:"hard-reconcile-v2",level:"hard",mode:"THINK",prompt:"Reconcile synthetic ledger starting 120: incoming 30 (entry R1), duplicate R1 ignored, outgoing 45, pending incoming 20 ignored, accepted return 7, correction -2. Return JSON object with balance and number of accepted movements (excluding opening).",expected:{balance:110,movements:4}},
    {mission:"hard-permissions-v2",level:"hard",mode:"THINK",prompt:"Rules: explicit deny overrides allow; read is allowed to editors and viewers, write only editors; delete only admins; record X has explicit deny for editor write. For editor E on X and viewer V on Y, return JSON object with arrays E and V containing allowed actions from [read,write,delete] in that order.",expected:{E:["read"],V:["read"]}},
    {mission:"hard-resource-v2",level:"hard",mode:"THINK",prompt:"One GPU slot and one CPU slot are empty. Queue in order: A CPU background, B GPU interactive, C CPU interactive, D GPU background. Interactive has priority within each lane; slots are independent. Return JSON object with keys gpu and cpu mapping to the job IDs that start now.",expected:{gpu:"B",cpu:"C"}},
  ];
}
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const available = (caps, model) => Array.isArray(caps?.models) && caps.models.includes(model)
  && caps.active === 0 && caps.queued === 0;
export async function qualify({get,post,model,record=false,pause=sleep,timeout=180000}) {
  const caps=await get("/v1/capabilities");
  if (!available(caps, model)) throw Error("model not advertised or engine occupied");
  if (!["qwen4-35b-a3b","deepseek-9b","kimi-k3-9b","venus"].includes(model)) throw Error("model not recognized by the Ollobu private gateway");
  const results=[];
  for(const c of autoCases()) {
    // A later probe can fail after completed jobs. Keep their evidence so an
    // interrupted campaign cannot silently leave the older pass in force.
    let current;
    try { current = await get("/v1/capabilities"); }
    catch (error) {
      if (!results.length) throw error;
      break;
    }
    if (!available(current, model)) break;
    const start=performance.now(); let id=null, done=false;
    const row={mission:c.mission,level:c.level,model,method:"conversation",status:"error",exact:false,seconds:null,tokens:null};
    try {
      const job=await post("/v1/jobs",{objective:c.prompt,mode:c.mode,priority:"background",workspace_id:"ollobu-auto-bench",model,max_tokens:512,requested_tools:[]});
      if(!/^[a-f0-9]{32}$/.test(job.id??""))throw Error("invalid job receipt");
      id=job.id;
      while(performance.now()-start<timeout){
        const j=await get("/v1/jobs/"+id);
        if(["succeeded","failed","cancelled","blocked"].includes(j.status)){
          done=true; row.status=j.status==="blocked"?"failed":j.status;
          row.seconds=(performance.now()-start)/1000;
          row.tokens=Number.isInteger(j.metrics?.tokens)?j.metrics.tokens:null;
          if(j.status==="succeeded" && !j.result?.truncated) {
            try {row.exact=isDeepStrictEqual(JSON.parse(j.result?.answer??""),c.expected)} catch {}
          }
          break;
        }
        await pause(500);
      }
      if(!done){row.status="timeout";row.seconds=(performance.now()-start)/1000;}
    } catch {row.seconds=(performance.now()-start)/1000;}
    finally{if(id&&!done)await post("/v1/jobs/"+id+"/cancel",{}).catch(()=>{});}
    results.push(row);
    if(!done)break;
  }
  const run=randomUUID();
  // A started but incomplete qualification must invalidate older passes, rather
  // than silently disappearing from the registry. Never record invented outcomes.
  let recorded=false;
  if(record && results.length) {
    const receipt=await post("/v1/bench/results",{suite,run,results});
    if(receipt?.recorded!==results.length)throw Error("benchmark receipt does not match submitted results");
    recorded=true;
  }
  return {suite,run,model,complete:results.length===autoCases().length,recorded,results};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const args=process.argv.slice(2);
    if(!args.includes("--execute"))throw Error("Explicit --execute and model alias required; no calls made");
    const model=args.find(x=>!x.startsWith("--"));
    const host=process.env.CONTABO_ORCHESTRATOR_HOST, port=Number(process.env.CONTABO_ORCHESTRATOR_PORT||8000), token=process.env.CONTABO_ORCHESTRATOR_TOKEN;
    // Dedicated internal container alias or loopback only, never a public endpoint/provider.
    if(!host || !/^(?:[a-z][a-z0-9-]{0,62}|127\.0\.0\.1)$/.test(host)||!Number.isInteger(port)||port<1||port>65535||!token)throw Error("Missing authorized internal orchestrator settings");
    const call=async(method,path,body)=>{
      const r=await fetch(`http://${host}:${port}${path}`,{method,redirect:"error",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error("Orchestrator HTTP "+r.status);
      return r.json();
    };
    const report = await qualify({get:p=>call("GET",p),post:(p,b)=>call("POST",p,b),model,record:args.includes("--record")});
    console.log(JSON.stringify(report, null, 2));
    if (!report.complete) process.exitCode = 2;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
