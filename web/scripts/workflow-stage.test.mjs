import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { directWorkflowLimit, DIRECT_WORKFLOW_LIMIT, workflowStageText } from "../src/lib/workflowStage.ts";
const node = { kind:"action", config:{operation:{kind:"select"}} };
const http = { kind:"action", config:{operation:{kind:"http"},disabled:true} };
test("50 total nodes and 20 HTTP operations are the inclusive direct runner limit",()=>{
  assert.equal(directWorkflowLimit([...Array(30).fill(node),...Array(20).fill(http)]),null);
  assert.deepEqual(directWorkflowLimit([...Array(31).fill(node),...Array(20).fill(http)]),{nodes:51,http:20});
  assert.deepEqual(directWorkflowLimit([...Array(29).fill(node),...Array(21).fill(http)]),{nodes:50,http:21});
  assert.deepEqual(directWorkflowLimit(Array(51).fill(node)),{nodes:51,http:0});
  assert.equal(directWorkflowLimit(Array(21).fill({kind:"condition",config:{operation:{kind:"http"}}})),null);
});
test("frontend limit matches actual server's non-effecting preflight and all ten locales have text",async()=>{
  const text=await readFile(new URL("../../server/src/workflow-runner.ts",import.meta.url),"utf8");
  const m=text.match(/RUN_LIMITS = \{[^\n]*nodes: (\d+), http: (\d+)/);
  assert.ok(m);
  assert.deepEqual(DIRECT_WORKFLOW_LIMIT,{nodes:Number(m[1]),http:Number(m[2])});
  for(const lang of ["fr","en","de","es","it","pt","zh","ja","ar","hi"]){
    const labels=workflowStageText(lang);
    assert.ok(Object.values(labels).every(x=>x.length>0),lang);
    assert.match(labels.limit,/50/);assert.match(labels.limit,/20/);
  }
  assert.equal(workflowStageText("fr-FR").editor,"Éditeur");
});
