import assert from "node:assert/strict";
import { test } from "node:test";
import { workflowChantierProposal } from "../src/workflow-chantier-proposal.js";
import { projectWorkflowRuntime } from "../src/workflow-runtime-status.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";
import type { Chantier, ChantierTask } from "../src/chantiertypes.js";
const draft:WorkflowDraft={id:"wf",ownerId:"owner",version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"Manual"},{id:"a",kind:"agent",label:"A",agentId:"aa"},{id:"b",kind:"agent",label:"B",agentId:"bb"}],edges:[{id:"e1",source:"start",target:"a"},{id:"e2",source:"a",target:"b"}]};
function project():Chantier{return {id:"ch",title:"Test",brief:"",plannerBotId:"aa",status:"running",plan:workflowChantierProposal(draft,"owner",()=>true).plan,note:"",createdAt:1,approvedAt:2,endedAt:null,updatedAt:2} as Chantier;}
const tasks:ChantierTask[]=[{key:"wf-1",state:"accepted",botId:"aa",thread:1,goalId:"g",attempts:1,extra:0,waiting:"",note:"private output",startedAt:2,endedAt:3},{key:"wf-2",state:"running",botId:"bb",thread:2,goalId:"g2",attempts:1,extra:0,waiting:"",note:"",startedAt:3,endedAt:null}];
test("WF03: projects actual states without output or goal identifiers",()=>{
 const p=projectWorkflowRuntime(draft,"owner",4,project(),tasks,()=>true,123);
 assert.equal(p.state,"linked");assert.equal(p.observedAt,123);
 assert.deepEqual(p.nodes,[{nodeId:"a",state:"accepted",attempts:1},{nodeId:"b",state:"running",attempts:1}]);
 assert.ok(!JSON.stringify(p).includes("private output"));assert.ok(!JSON.stringify(p).includes("goalId"));
});
test("WF03: rejects drift and unavailable agents, and never invents task success",()=>{
 const x=project();x.plan!.edges=[];assert.equal(projectWorkflowRuntime(draft,"owner",1,x,tasks,()=>true).state,"plan-changed");
 assert.equal(projectWorkflowRuntime(draft,"owner",1,project(),tasks,id=>id!=="bb").state,"unavailable");
 assert.equal(projectWorkflowRuntime(draft,"other",1,project(),tasks,()=>true).state,"unavailable");
 assert.equal(projectWorkflowRuntime(draft,"owner",1,null,[],()=>true).state,"unavailable");
 assert.ok(projectWorkflowRuntime(draft,"owner",1,project(),[],()=>true).nodes.every(n=>n.state==="unknown"));
 const p=project();p.status="proposed";assert.ok(projectWorkflowRuntime(draft,"owner",1,p,[],()=>true).nodes.every(n=>n.state==="planned"));
});


test("WF03: verified transfer metadata maps only to matching edges and observed attempts",()=>{
 const receipts=[{task_key:"wf-2",upstream_key:"wf-1",attempt:1,batch_id:"batch-a",files:2,bytes:25,verified_at:100},
 {task_key:"wf-2",upstream_key:"wf-1",attempt:2,batch_id:"future",files:1,bytes:2,verified_at:110},
 {task_key:"wf-2",upstream_key:"unknown",attempt:1,batch_id:"other",files:1,bytes:2,verified_at:110}];
 const p=projectWorkflowRuntime(draft,"owner",4,project(),tasks,()=>true,123,receipts);
 assert.equal(p.workflowId,"wf");
 assert.deepEqual(p.transfers,[{edgeId:"e2",receiptId:"batch-a:e2",attempt:1,files:2,bytes:25,verifiedAt:100}]);
 const changed=project();changed.plan!.edges=[];
 assert.deepEqual(projectWorkflowRuntime(draft,"owner",4,changed,tasks,()=>true,123,receipts).transfers,[]);
 assert.deepEqual(projectWorkflowRuntime(draft,"owner",4,project(),tasks,()=>false,123,receipts).transfers,[]);
});
