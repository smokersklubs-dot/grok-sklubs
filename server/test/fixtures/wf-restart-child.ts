// Child process for workflow-restart.test.ts: one "life" of the server on a shared DATA_DIR.
import type { WorkflowDraft } from "../../src/workflow-draft.js";
process.env.SESSION_SECRET="wf-restart-secret-wf-restart-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.OPEN_SIGNUP="1";
process.env.EMAIL_VERIFICATION="0";process.env.DEFAULT_MODEL="demo:demo";
const {api}=await import("../../src/routes.js");
const {routines,runs}=await import("../../src/routines.js");
const {dueRoutine}=await import("../../src/scheduler.js");
const mode=process.argv[2]!;const slot=Number(process.argv[3]);
let jar="";
async function call(method:string,url:string,body?:unknown){
 const res=await api.request(url,{method,headers:{"content-type":"application/json",origin:"http://localhost",host:"localhost",cookie:jar},body:body===undefined?undefined:JSON.stringify(body)});
 const c=res.headers.get("set-cookie");if(c)jar=c.split(";")[0]!;
 return {status:res.status,json:await res.json() as any};
}
async function done(id:string){for(let i=0;i<250;i++){const d=runs.list(id).find(r=>r.status==="done");if(d)return d;await new Promise(r=>setTimeout(r,20));}throw Error("no receipt");}
const out:Record<string,unknown>={};
if(mode==="setup"){
 await call("POST","/auth/signup",{email:"restart-"+slot+"@example.com",name:"R",password:"password-1",locale:"en"});
 const bot=(await call("GET","/bots")).json.bots.find((b:any)=>b.kind==="agent");
 const g:WorkflowDraft={id:"restart"+slot,ownerId:"x",version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"I",config:{input:{n:7}}},{id:"r",kind:"report",label:"R"}],edges:[{id:"e",source:"s",target:"r"}]};
 await call("POST","/workflow-drafts",g);
 const b=await call("POST","/bots/"+bot.id+"/workflow-routine",{name:"restart",schedule:"0 * * * *",timezone:"UTC",target:"restart"+slot+"@1"});
 const id=b.json.routine.id;
 await call("PATCH","/routines/"+id+"/automation/enabled",{enabled:true,expectedTarget:b.json.automation.target});
 out.id=id;
}else{
 const id=process.argv[4]!;const r=routines.byId(id)!;
 if(mode==="fire"){out.result=await dueRoutine(r,slot);await done(id);}
 else if(mode==="claim-only"){out.claimed=routines.claimSlot(id,String(slot));} // crash right after the claim, before any receipt
 else if(mode==="again"){out.result=await dueRoutine(r,slot);await new Promise(x=>setTimeout(x,300));}
 out.enabled=routines.byId(id)!.enabled;
 out.done=runs.list(id).filter(x=>x.status==="done").length;
 out.running=runs.list(id).filter(x=>x.status==="running").length;
 out.errors=runs.list(id).filter(x=>x.status==="error").length;
}
console.log("RESULT "+JSON.stringify(out));
process.exit(0);
