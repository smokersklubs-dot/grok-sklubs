/** Offline-only Ollama benchmark. Does not pull weights, call cloud APIs, or change settings. */
import { cases, score } from './benchmark.mjs';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const MAX_BODY = 1024 * 1024;
function checkOptions({model, port, limit, timeoutMs}) {
  if(typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.\/:\-]{0,127}$/.test(model) || /cloud/i.test(model))
    throw Error('A named, locally installed, non-cloud model is required');
  if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid loopback port');
  if(!Number.isInteger(limit)||limit<1||limit>cases().length) throw Error('Invalid case limit');
  if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>120000) throw Error('Invalid timeout');
}
async function request(base,path,timeoutMs,body) {
  const response = await fetch(base+path,{
    method:body===undefined?'GET':'POST',
    ...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)}),
    redirect:'error',signal:AbortSignal.timeout(timeoutMs)
  });
  if(!response.ok){await response.body?.cancel();throw Error('Local HTTP '+response.status);}
  if(!response.body)throw Error('Empty response');
  const chunks=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.byteLength;
    if(size>MAX_BODY) throw Error('Response exceeds qualification limit');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function qualifyLocal({model,port=11434,limit=300,timeoutMs=30000}={}) {
  checkOptions({model,port,limit,timeoutMs});
  const base='http://127.0.0.1:'+port, manifest=cases().slice(0,limit);
  const tags=await request(base,'/api/tags',timeoutMs);
  const installed=Array.isArray(tags?.models)?tags.models.filter(m=>m?.name===model):[];
  if(installed.length!==1)throw Error('Exact model not present in the local registry; no pull attempted');
  const entry=installed[0];
  if(typeof entry.digest!=='string'||!/^[a-f0-9]{64}$/i.test(entry.digest)||!Number.isSafeInteger(entry.size)||entry.size<=0||
     entry.remote_host||entry.remote_model||entry.details?.remote_host||entry.details?.remote_model)
    throw Error('Local model identity or local weights not established');
  const responses=[];
  for(const c of manifest){
    const start=performance.now();
    try{
      const answer=await request(base,'/api/chat',timeoutMs,{
        model,stream:false,options:{temperature:0,num_predict:128},
        messages:[{role:'system',content:'Respond with exactly the requested JSON value, no markup.'},{role:'user',content:c.prompt}]
      });
      if(answer?.model!==model||answer?.done!==true||answer?.error||typeof answer?.message?.content!=='string'||!answer.message.content.trim())
        throw Error('Incomplete or mismatched model response');
      responses.push({id:c.id,output:answer.message.content,latencyMs:performance.now()-start});
    }catch{
      responses.push({id:c.id,error:'local_inference_failed',latencyMs:performance.now()-start});
      break; // no retry, stop on service/protocol failure to preserve resources
    }
  }
  const after=await request(base,'/api/tags',timeoutMs);
  const same=Array.isArray(after?.models)&&after.models.filter(m=>m?.name===model&&m.digest===entry.digest&&m.size===entry.size).length===1;
  if(!same)throw Error('Model identity changed during qualification');
  const report=score(manifest,responses);
  return {...report,model,modelDigest:entry.digest,modelBytes:entry.size,
    evidenceKind:'local-endpoint-observation',liveEvidenceVerified:false,
    requestedCases:limit,fullCampaign:limit===cases().length,
    success:report.complete&&report.passed===report.total,
    // An endpoint response does not attest physical execution or zero provider cost.
    inferenceEvidence:'loopback-response-only',responses};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [model,limit='300',port='11434']=process.argv.slice(2);
  try{
    const report=await qualifyLocal({model,limit:Number(limit),port:Number(port)});
    console.log(JSON.stringify(report,null,2));
    process.exitCode=report.success?0:1;
  }catch(e){console.error('Qualification blocked:',e.message);process.exitCode=2;}
}
