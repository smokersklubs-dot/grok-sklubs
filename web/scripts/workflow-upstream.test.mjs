import assert from "node:assert/strict";
import { test } from "node:test";
import { workflowUpstream } from "../src/components/workflowUpstream.ts";
const saved={id:"workflow",ownerId:"owner",version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"Start",config:{input:{x:1}}},{id:"source",kind:"action",label:"Source",config:{operation:{kind:"select",path:""}}},{id:"target",kind:"action",label:"Target"},{id:"other",kind:"action",label:"Other"}],edges:[{id:"a",source:"start",target:"source"},{id:"b",source:"source",target:"target"},{id:"c",source:"start",target:"other"}]};
const fields=[{path:"/x",type:"nombre",sample:"1"}];
const run={id:"run",draftId:"workflow",revision:2,steps:[{nodeId:"source",label:"Source",status:"ok",output:'{"x":1}',fields},{nodeId:"other",label:"Other",status:"ok",output:'{"x":2}',fields}]};
const input=(draft=saved,last=run)=>workflowUpstream(draft,saved,2,"target",last);
test("workflow mapping samples are scoped to saved run and unchanged upstream dependencies",()=>{
  assert.deepEqual(input()[0].value,{x:1});
  assert.equal(input()[0].nodeId,"source");
  assert.deepEqual(input()[0].joinSample,{x:1});
  assert.equal(input(saved,{...run,draftId:"foreign"}).length,0);
  assert.equal(input(saved,{...run,revision:1}).length,0);
  assert.equal(input({...saved,id:"foreign"}).length,0);
  const draft=structuredClone(saved); draft.nodes[1].position={x:100,y:100}; draft.nodes[2].config={operation:{kind:"select",path:"/x"}}; draft.nodes[3].label="Other changed";
  assert.deepEqual(input(draft)[0].value,{x:1},"layout or consumer/unrelated edits preserve the actual producer sample");
  draft.nodes[0].config.input.x=7;
  assert.equal(input(draft).length,0,"an upstream ancestor changed; old input must not appear current");
});
test("multiple or invalid outputs never become a fabricated single input",()=>{
  const draft=structuredClone(saved); draft.edges.push({id:"d",source:"other",target:"target"});
  assert.deepEqual(input(draft).map(x=>[x.label,x.value]),[["Source",undefined],["Other",undefined]]);
  assert.deepEqual(input(draft).map(x=>[x.nodeId,x.joinSample]),[["source",{x:1}],["other",{x:2}]]);
  for(const status of ["error","waiting","skipped"]) assert.equal(input(saved,{...run,steps:[{...run.steps[0],status}]}).length,0);
  assert.equal(input(saved,{...run,steps:[{...run.steps[0],uncertain:true}]}).length,0);
  assert.equal(input(saved,{...run,steps:[{...run.steps[0],output:"Pinned · {\"x\":1}"}]})[0].value,undefined);
  assert.equal(input(saved,{...run,steps:[{...run.steps[0],output:"[1,2]",partial:true}]})[0].partial,true,"valid partial sample stays explicitly identified");
  assert.equal(input(saved,{...run,steps:[{...run.steps[0],partial:true}]})[0].joinSample,undefined);
});

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

test("browser: real data editor refreshes on changed input and discards late results after removing the sample", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 120_000,
}, async t=>{
  const root=join(dirname(fileURLToPath(import.meta.url)),".."), cacheDir=await mkdtemp(join(tmpdir(),"sklubot-workflow-sample-"));
  const {createServer}=await import("vite");
  const entry="/workflow-sample-test.mjs"; let vite,browser;
  t.after(async()=>{ await browser?.close(); await vite?.close(); await rm(cacheDir,{recursive:true,force:true,maxRetries:3}); });
  vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
    name:"workflow-sample-test",enforce:"pre",
    resolveId(id){if(id===entry)return "\0"+entry;},
    load(id){if(id!=="\0"+entry)return;return `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {WorkflowDataEditor} from "/src/components/WorkflowDataEditor.tsx";
      import {useStore} from "/src/store.ts";
      import {localeReady} from "/src/i18n/index.ts";
      import "/src/components/WorkflowStudio.css";
      useStore.setState({user:{id:"u1",name:"Test",email:"test@example.test"},bots:{}});
      await localeReady;
      const root=createRoot(document.getElementById("root"));
      window.sample=(value,active=true)=>root.render(React.createElement(WorkflowDataEditor,{
        kind:"action",accountId:"u1",active,config:{operation:{kind:"select",path:"/x"}},disabled:false,onApply:()=>{},
        upstream:value===null?[]:[{label:"Source",fields:[{path:"/x",type:"texte",sample:value}],value:{x:value}}]
      }));
      window.sample("one");
    `;},
    configureServer(server){server.middlewares.use("/__test_workflow_sample",async(_req,res)=>{
      res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__test_workflow_sample",`<div id="root"></div><script type="module" src="${entry}"></script>`));
    });},
  }]});
  await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({locale:"en-US"}), errors=[], requested=[];
  page.on("pageerror",error=>errors.push(error.message));
  const pending=new Map(), release=new Map();
  for(const key of ["two","four"]) pending.set(key,new Promise(resolve=>release.set(key,resolve)));
  await page.route("**/api/workflow-ops/preview",async route=>{
    const value=route.request().postDataJSON().sample.x;
    requested.push(value);
    if(pending.has(value))await pending.get(value);
    await route.fulfill({json:{ok:true,value}}).catch(()=>{}); // aborted stale browser request
  });
  t.after(()=>release.forEach(resolve=>resolve()));
  await page.goto(vite.resolvedUrls.local[0]+"__test_workflow_sample");
  const out=page.locator(".wf-ndv-out");
  await out.locator('[role="tab"]',{hasText:"JSON"}).click();
  const readOutput=()=>out.locator("pre").textContent();
  assert.equal(await readOutput(), '"one"');
  const twoRequest=page.waitForRequest(r=>r.url().endsWith("/workflow-ops/preview")&&r.postDataJSON().sample.x==="two");
  await page.evaluate(()=>window.sample("two"));await twoRequest;
  assert.notEqual(await out.getAttribute("data-state"),"ok","old result cannot be displayed as current");
  await page.evaluate(()=>window.sample("three"));
  await out.locator('pre').waitFor();
  assert.equal(await readOutput(),'"three"');
  release.get("two")(); await page.waitForTimeout(100);
  assert.equal(await readOutput(),'"three"',"late old response is not applied");
  const fourRequest=page.waitForRequest(r=>r.url().endsWith("/workflow-ops/preview")&&r.postDataJSON().sample.x==="four");
  await page.evaluate(()=>window.sample("four"));await fourRequest;
  await page.evaluate(()=>window.sample(null));
  await page.waitForFunction(()=>document.querySelector(".wf-ndv-out")?.getAttribute("data-state")==="idle");
  release.get("four")(); await page.waitForTimeout(100);
  assert.equal(await out.getAttribute("data-state"),"idle");
  assert.equal(await out.locator("pre").count(),0);
  await page.evaluate(()=>window.sample("hidden",false));
  await page.waitForTimeout(500);
  assert.equal(await out.getAttribute("data-state"),"idle","inactive inspector performs no preview request");
  assert.deepEqual(requested,["one","two","three","four"]);
  assert.deepEqual(errors,[]);
});
