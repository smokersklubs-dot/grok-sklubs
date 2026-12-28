import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(),"ollobu-workflow-scope-"));
process.env.SESSION_SECRET = "test-workflow-scope-fixture-only";
const { users } = await import("../src/store.js");
const { runWorkflow, workflowRuns } = await import("../src/workflow-runner.js");
const { writeApprovals, sweepWrites } = await import("../src/workflow-write-approvals.js");
const {q}=await import("../src/db.js");
const {seal}=await import("../src/auth.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";
const owner = users.create("scope-owner@example.test","Owner","fixture","fr");
let seq = 0;
const graph = (): WorkflowDraft => ({
  id: "scope-"+(++seq), ownerId: owner.id, version: 1,status:"draft",
  nodes: [
    {id:"s",kind:"trigger",label:"Input",config:{input:{n:7}}},
    {id:"gate",kind:"approval",label:"Validate"},
    {id:"target",kind:"report",label:"Requested preview"},
    {id:"next",kind:"approval",label:"Outside preview"},
    {id:"end",kind:"report",label:"Final"}
  ],
  edges: [{id:"e1",source:"s",target:"gate"},{id:"e2",source:"gate",target:"target"},{id:"e3",source:"target",target:"next"},{id:"e4",source:"next",target:"end"}]
});
const pending = (draftId:string) => writeApprovals.list(owner.id,"pending").filter(a=>a.draftId===draftId);
test("approving a step in a partial manual run never activates later blocks",async()=>{
  const d=graph(); const held=await runWorkflow(d,owner.id,{revision:1,source:"manual",until:"target"});
  assert.equal(held.status,"awaiting_approval");
  assert.equal(pending(d.id).length,1);
  sweepWrites(); // same recovery sweep used at startup; a pending approval remains pending
  await writeApprovals.decide(owner.id,pending(d.id)[0]!.id,"approve");
  const done=workflowRuns.get(owner.id,held.id)!;
  assert.equal(done.status,"ok");
  assert.equal(done.steps.find(s=>s.nodeId==="target")?.status,"ok");
  assert.equal(done.steps.find(s=>s.nodeId==="next")?.status,"skipped");
  assert.equal(done.steps.find(s=>s.nodeId==="end")?.status,"skipped");
  assert.deepEqual(JSON.parse(done.result!),{n:7});
  assert.equal(pending(d.id).length,0);
});
test("an approval is itself a valid last preview block",async()=>{
  const d=graph();const held=await runWorkflow(d,owner.id,{revision:1,source:"manual",until:"gate"});
  await writeApprovals.decide(owner.id,pending(d.id)[0]!.id,"approve");
  const done=workflowRuns.get(owner.id,held.id)!;
  assert.equal(done.status,"ok");
  assert.equal(done.steps.find(s=>s.nodeId==="target")?.status,"skipped");
  assert.deepEqual(JSON.parse(done.result!),{n:7});assert.equal(pending(d.id).length,0);
});
test("full manual and unattended runs continue into the next deliberate approval",async()=>{
  for(const source of ["manual","schedule"] as const){
    const d=graph();const held=await runWorkflow(d,owner.id,{revision:1,source});
    await writeApprovals.decide(owner.id,pending(d.id)[0]!.id,"approve");
    assert.equal(workflowRuns.get(owner.id,held.id)?.status,"awaiting_approval");
    const a=pending(d.id);assert.equal(a.length,1);assert.equal(a[0]!.nodeId,"next");
    await writeApprovals.decide(owner.id,a[0]!.id,"approve");
    const done=workflowRuns.get(owner.id,held.id)!;assert.equal(done.status,"ok");assert.deepEqual(JSON.parse(done.result!),{n:7});
  }
});
test("old manual snapshot lacking scope cannot resume an ambiguous run", async()=>{
   const d=graph();const held=await runWorkflow(d,owner.id,{revision:1,source:"manual",until:"target"});
   const old={draft:d,opts:{source:"manual",revision:1},results:[["s",{n:7}]],choices:[],steps:[{nodeId:"s",label:"Input",kind:"trigger",status:"ok",startedAt:1,ms:0}],total:7,calls:0,heldIndex:1};
   const a=pending(d.id)[0]!;
   q.run("UPDATE workflow_write_approvals SET resume_enc = ? WHERE id = ?",seal(JSON.stringify(old)),a.id);
   await writeApprovals.decide(owner.id,a.id,"approve");
   const done=workflowRuns.get(owner.id,held.id)!;
   assert.equal(done.status,"error");assert.match(done.error,/périmètre/i);
   assert.equal(pending(d.id).length,0);
   assert.equal(writeApprovals.get(owner.id,a.id)?.status,"done");
   assert.equal(done.steps.find(s=>s.nodeId==="next")?.status,"skipped");
   await assert.rejects(writeApprovals.decide(owner.id,a.id,"approve"));
});
test("unknown preview target is rejected before recording a run", async()=>{
  const d=graph();await assert.rejects(runWorkflow(d,owner.id,{revision:1,source:"manual",until:"missing"}));
  assert.equal(workflowRuns.list(owner.id,d.id).length,0);
});
test("old unattended snapshots remain resumable because they never had a manual preview",async()=>{
  const d=graph();const held=await runWorkflow(d,owner.id,{revision:1,source:"schedule"});
  const a=pending(d.id)[0]!;
  const old={draft:d,opts:{source:"schedule",revision:1},results:[["s",{n:7}]],choices:[],steps:[{nodeId:"s",label:"Input",kind:"trigger",status:"ok",startedAt:1,ms:0}],total:7,calls:0,heldIndex:1};
  q.run("UPDATE workflow_write_approvals SET resume_enc = ? WHERE id = ?",seal(JSON.stringify(old)),a.id);
  sweepWrites();
  await writeApprovals.decide(owner.id,a.id,"approve");
  assert.equal(workflowRuns.get(owner.id,held.id)?.status,"awaiting_approval");
  assert.equal(pending(d.id)[0]?.nodeId,"next");
  await writeApprovals.decide(owner.id,pending(d.id)[0]!.id,"approve");
  assert.equal(workflowRuns.get(owner.id,held.id)?.status,"ok");
});
