import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(),"ollobu-approval-recovery-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
const {runWorkflow,workflowRuns}=await import("../src/workflow-runner.js");
const {writeApprovals}=await import("../src/workflow-write-approvals.js");
const {users}=await import("../src/store.js");
const {hashPassword}=await import("../src/auth.js");
const {q}=await import("../src/db.js");
import type {WorkflowDraft} from "../src/workflow-draft.js";

const owner=users.create("approval-recovery-owner@example.test","Owner",hashPassword("owner-password-1"),"fr");
const outsider=users.create("approval-recovery-other@example.test","Other",hashPassword("other-password-1"),"fr");
let serial=0;
const trigger={id:"t",kind:"trigger" as const,label:"Start",config:{input:{customer:1}}};
const write=(config:Record<string,unknown>={})=>({id:"w",kind:"action" as const,label:"Write",
 config:{operation:{kind:"http",method:"POST",url:"https://fixture.example.test/order",retries:0,body:{mode:"input"}},...config}});
const gate=(id="g")=>({id,kind:"approval" as const,label:"Review "+id});
const report={id:"r",kind:"report" as const,label:"Report"};
function graph(nodes:WorkflowDraft["nodes"]):WorkflowDraft {
 return {id:"recovery-"+(++serial),ownerId:owner.id,version:1,status:"draft",nodes,
 edges:nodes.slice(1).map((n,i)=>({id:"edge"+i,source:nodes[i]!.id,target:n.id}))};
}
const schedule=(draft:WorkflowDraft)=>runWorkflow(draft,owner.id,{source:"schedule",revision:1});
const pending=(draftId:string)=>writeApprovals.list(owner.id,"pending").filter(a=>a.draftId===draftId);
let calls=0;
const fake=async()=>{calls++;return new Response('{"ok":true}',{status:200,headers:{"content-type":"application/json"}});};
const noRemote=async()=>{calls++;return new Response('{"error":"rejected before accepting"}',{status:400,headers:{"content-type":"application/json"}});};
const older=()=>Date.now()-7*60_000;

test("missing run cannot authorize a stored write; another account cannot decide",async()=>{
 const d=graph([trigger,write(),report]);const r=await schedule(d);const a=pending(d.id)[0]!;
 await assert.rejects(()=>writeApprovals.decide(outsider.id,a.id,"approve",fake),/introuvable/);
 q.run("DELETE FROM workflow_runs WHERE owner_id=? AND id=?",owner.id,r.id);
 const before=calls;
 const decision=await Promise.allSettled([writeApprovals.decide(owner.id,a.id,"approve",fake)]);
 assert.equal(calls,before,"missing run must never reach write transport");assert.equal(decision[0]?.status,"rejected");
 assert.equal(writeApprovals.get(owner.id,a.id)?.status,"expired");
 await assert.rejects(()=>writeApprovals.decide(owner.id,a.id,"approve",fake),/expiré/);
});

test("checkpoint not durably stored: no external write and no false continuation",async()=>{
 const d=graph([trigger,write(),report]);const r=await schedule(d);const a=pending(d.id)[0]!;
 q.run("UPDATE workflow_write_approvals SET resume_enc=NULL WHERE id=? AND owner_id=?",a.id,owner.id);
 const before=calls;
 const decision=await Promise.allSettled([writeApprovals.decide(owner.id,a.id,"approve",fake)]);
 assert.equal(calls,before,"missing checkpoint must never reach write transport");assert.equal(decision[0]?.status,"rejected");
 assert.equal(workflowRuns.get(owner.id,r.id)?.status,"error");
 assert.equal(workflowRuns.get(owner.id,r.id)?.steps.find(s=>s.nodeId==="r")?.status,"skipped");
});

test("a completed approval whose continuation was lost is explicitly stopped without replay",async()=>{
 const d=graph([trigger,gate(),report]);const r=await schedule(d);const a=pending(d.id)[0]!;
 // Simulated durable crash boundary: the approval answer was committed but the graph never claimed it.
 q.run("UPDATE workflow_write_approvals SET status='done',decided_at=? WHERE id=? AND owner_id=?",older(),a.id,owner.id);
 const before=calls;
 writeApprovals.reconcile();const stopped=workflowRuns.get(owner.id,r.id)!;
 assert.equal(stopped.status,"error");assert.match(stopped.error,/Validation enregistrée.*reprise.*interrompue/);
 assert.equal(stopped.steps.find(s=>s.nodeId==="r")?.status,"skipped");assert.equal(calls,before);
});

test("an older failed write with onError continue does not close the next human validation",async()=>{
 const d=graph([trigger,write({onError:"continue"}),gate(),report]);const r=await schedule(d);
 const [first]=pending(d.id);const before=calls;
 const a=await writeApprovals.decide(owner.id,first!.id,"approve",noRemote);
 assert.equal(a.status,"failed");assert.equal(calls,before+1);
 const current=workflowRuns.get(owner.id,r.id)!;
 assert.equal(current.status,"awaiting_approval",current.error);
 const [second]=pending(d.id);assert.equal(second?.nodeId,"g");
 await writeApprovals.decide(owner.id,second!.id,"approve",fake);
 assert.equal(workflowRuns.get(owner.id,r.id)?.status,"ok");
 assert.equal(calls,before+1,"human validation does not send anything");
});

test("long owner wait does not classify the freshly resumed run as abandoned",async()=>{
 const d=graph([trigger,gate(),report]);const r=await schedule(d);const a=pending(d.id)[0]!;
 q.run("UPDATE workflow_runs SET status='running',started_at=? WHERE id=? AND owner_id=?",older(),r.id,owner.id);
 q.run("UPDATE workflow_write_approvals SET status='done',decided_at=? WHERE id=? AND owner_id=?",Date.now(),a.id,owner.id);
 writeApprovals.reconcile();assert.equal(workflowRuns.get(owner.id,r.id)?.status,"running");
 // Earlier gate's terminal row cannot settle a new current gate.
 q.run("UPDATE workflow_runs SET started_at=? WHERE id=? AND owner_id=?",older(),r.id,owner.id);
 q.run("UPDATE workflow_write_approvals SET created_at=?,decided_at=? WHERE id=? AND owner_id=?",older(),older(),a.id,owner.id);
 writeApprovals.reconcile();assert.equal(workflowRuns.get(owner.id,r.id)?.status,"error");
});

test("normal approval still sends once with exact current checkpoint",async()=>{
 const d=graph([trigger,write(),report]);const r=await schedule(d);const a=pending(d.id)[0]!;
 const before=calls;
 const result=await Promise.allSettled([writeApprovals.decide(owner.id,a.id,"approve",fake),writeApprovals.decide(owner.id,a.id,"approve",fake)]);
 assert.equal(result.filter(x=>x.status==="fulfilled").length,1);assert.equal(calls,before+1);
 assert.equal(workflowRuns.get(owner.id,r.id)?.status,"ok");
});

test("an earlier completed validation cannot stop a later waiting validation",async()=>{
 const d=graph([trigger,gate("g1"),gate("g2"),report]);const r=await schedule(d);
 const [first]=pending(d.id);await writeApprovals.decide(owner.id,first!.id,"approve",fake);
 q.run("UPDATE workflow_write_approvals SET created_at=?,decided_at=? WHERE id=? AND owner_id=?",older(),older(),first!.id,owner.id);
 writeApprovals.reconcile();assert.equal(workflowRuns.get(owner.id,r.id)?.status,"awaiting_approval");
 const [second]=pending(d.id);assert.equal(second?.nodeId,"g2");
 await writeApprovals.decide(owner.id,second!.id,"approve",fake);
 assert.equal(workflowRuns.get(owner.id,r.id)?.status,"ok");
});

test("fresh process immediately settles persisted completed gate without replay, twice",()=>{
 const dir=mkdtempSync(join(tmpdir(),"ollobu-approval-orphan-process-"));
 const life=(mode:string,...args:string)=>{
  const p=spawnSync(process.execPath,["--import","tsx","test/fixtures/wf-approval-orphan-child.ts",mode,...args],{
   env:{...process.env,DATA_DIR:dir},encoding:"utf8",timeout:60_000});
  assert.equal(p.status,0,p.stderr.slice(-500));
  const result=p.stdout.split("\n").find(x=>x.startsWith("RESULT "));
  assert(result,p.stderr.slice(-500));return JSON.parse(result.slice(7));
 };
 const before=life("boundary");assert.equal(before.status,"awaiting_approval");
 const after=life("check",before.owner,before.run,before.id);
 assert.equal(after.status,"error");assert.equal(after.approval,"done");assert.equal(after.step,"skipped");
 assert.match(after.error,/Validation enregistrée.*reprise.*interrompue/);
 assert.deepEqual(life("check",before.owner,before.run,before.id),after);
});
