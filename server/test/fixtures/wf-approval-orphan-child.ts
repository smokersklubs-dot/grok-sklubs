import type {WorkflowDraft} from "../../src/workflow-draft.js";
process.env.SESSION_SECRET="fixture-secret-for-restart-only";
const {runWorkflow,workflowRuns}=await import("../../src/workflow-runner.js");
const {writeApprovals}=await import("../../src/workflow-write-approvals.js");
const {users}=await import("../../src/store.js");
const {hashPassword}=await import("../../src/auth.js");
const {q}=await import("../../src/db.js");
const mode=process.argv[2];
if(mode==="boundary"){
 const owner=users.create("orphan-process@example.test","Owner",hashPassword("owner-password-1"),"fr");
 const draft:WorkflowDraft={id:"orphan-process",ownerId:owner.id,version:1,status:"draft",
  nodes:[{id:"t",kind:"trigger",label:"Start",config:{input:{customer:1}}},{id:"g",kind:"approval",label:"Review"},{id:"r",kind:"report",label:"Report"}],
  edges:[{id:"e1",source:"t",target:"g"},{id:"e2",source:"g",target:"r"}]};
 const r=await runWorkflow(draft,owner.id,{source:"schedule",revision:1});
 const a=writeApprovals.list(owner.id,"pending")[0]!;
 // Simulate persistence at the precise interrupted transaction boundary, not a second actual approval.
 q.run("UPDATE workflow_write_approvals SET status='done',decided_at=? WHERE owner_id=? AND id=?",Date.now(),owner.id,a.id);
 console.log("RESULT "+JSON.stringify({owner:owner.id,run:r.id,status:r.status,id:a.id}));
}else{
 const ownerId=process.argv[3]!,runId=process.argv[4]!,approvalId=process.argv[5]!;
 const run=workflowRuns.get(ownerId,runId)!;
 const approval=writeApprovals.get(ownerId,approvalId)!;
 console.log("RESULT "+JSON.stringify({status:run.status,error:run.error,step:run.steps.find(s=>s.nodeId==="r")?.status,approval:approval.status}));
}
