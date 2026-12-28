// Child process for workflow-restart.test.ts: one "life" of the server on a shared DATA_DIR.
import type { WorkflowDraft } from "../../src/workflow-draft.js";
process.env.ALLOW_PRIVATE_FETCH="1";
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
if(mode==="setup-read"){
 // Same life as "setup" but the graph holds a pinned connector_read against the parent's local HTTP fixture.
 const {users}=await import("../../src/store.js");
 const {seal}=await import("../../src/auth.js");
 const {apiConnectors,approveConnector}=await import("../../src/apiconnectors.js");
 const {httpReadSchema}=await import("../../src/universal-read-binding.js");
 const {capabilityProjection}=await import("../../src/universal-capabilities.js");
 await call("POST","/auth/signup",{email:"read-"+slot+"@example.com",name:"R",password:"password-123",locale:"en"});
 const me=users.byEmail("read-"+slot+"@example.com")!;
 const bot=(await call("GET","/bots")).json.bots.find((b:any)=>b.kind==="agent");
 const origin=process.argv[4]!;
 const pending=apiConnectors.create(me.id,bot.id,{name:"Fixture HTTP",baseUrl:origin+"/v1",host:"127.0.0.1",secret:"fixture-key",endpoints:[{method:"GET",path:"/items/{id}",description:"Fixture read"}]});
 if(!approveConnector(me.id,pending,seal("fixture-token-no-real-secret")).ok)throw Error("approve failed");
 const conn=apiConnectors.owned(me.id,pending.id)!;
 const cap=capabilityProjection([{adapter:"http",connectionId:conn.id,connectionName:conn.name,connectionState:"approved-not-tested",operation:"GET /items/{id}",schema:httpReadSchema(conn,"/items/{id}")!,effect:"read-declared"}])[0]!;
 const g:any={id:"rd"+slot,ownerId:"x",version:1,status:"draft",nodes:[{id:"s",kind:"trigger",label:"I",config:{input:{}}},{id:"x",kind:"action",label:"Read",config:{operation:{kind:"connector_read",bot_id:bot.id,capability_id:cap.id,schema_hash:cap.schemaHash,input:{id:"A_42"}}}},{id:"r",kind:"report",label:"R"}],edges:[{id:"e1",source:"s",target:"x"},{id:"e2",source:"x",target:"r"}]};
 const d=await call("POST","/workflow-drafts",g);
 if(d.status!==201)throw Error("draft "+d.status+JSON.stringify(d.json));
 const b=await call("POST","/bots/"+bot.id+"/workflow-routine",{name:"read",schedule:"0 * * * *",timezone:"UTC",target:"rd"+slot+"@1"});
 if(b.status!==201)throw Error("routine "+b.status+JSON.stringify(b.json));
 const id=b.json.routine.id;
 const en=await call("PATCH","/routines/"+id+"/automation/enabled",{enabled:true,expectedTarget:b.json.automation.target});
 if(en.status!==200)throw Error("enable "+en.status+JSON.stringify(en.json));
 out.id=id;
}else if(mode==="setup"){
 await call("POST","/auth/signup",{email:"restart-"+slot+"@example.com",name:"R",password:"password-123",locale:"en"});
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
