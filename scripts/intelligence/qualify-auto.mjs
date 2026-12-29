import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

export const suite = "ollobu-auto-v1";
export function autoCases() {
  const cases = [];
  for (let i=1;i<=5;i++) {
    cases.push({mission:"easy-"+i,level:"easy",mode:"FAST",prompt:`Return only a JSON number: ${i}+7.`,expected:i+7});
    cases.push({mission:"normal-"+i,level:"normal",mode:"THINK",prompt:`A synthetic order has ${i+12} boxes. Seven boxes were returned. Give only the current quantity as a JSON number, without explanation.`,expected:i+5});
    cases.push({mission:"hard-"+i,level:"hard",mode:"THINK",prompt:`Analyse the synthetic stock reconciliation: opening stock ${i+20}, receipt 11, cancelled receipt 2, dispatch 7, and accepted return 3. Count only the net accepted movements. Return only a JSON number for the final stock.`,expected:i+25});
  }
  return cases;
}
const sleep = ms => new Promise(r=>setTimeout(r,ms));
export async function qualify({get,post,model,record=false,pause=sleep,timeout=180000}) {
  const caps=await get("/v1/capabilities");
  if (!caps.models?.includes(model) || caps.active !== 0 || caps.queued !== 0) throw Error("model not advertised or engine occupied");
  if (!["qwen4-35b-a3b","deepseek-9b","kimi-k3-9b","venus"].includes(model)) throw Error("model not recognized by the Ollobu private gateway");
  const results=[];
  for(const c of autoCases()) {
    const current=await get("/v1/capabilities");
    if (!current.models?.includes(model) || current.active !== 0 || current.queued !== 0) throw Error("engine became occupied or model unavailable; incomplete run not recorded");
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
  if(record && results.length===autoCases().length)await post("/v1/bench/results",{suite,run,results});
  return {suite,run,model,complete:results.length===autoCases().length,recorded:record&&results.length===autoCases().length,results};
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
    console.log(JSON.stringify(await qualify({get:p=>call("GET",p),post:(p,b)=>call("POST",p,b),model,record:args.includes("--record")}),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
